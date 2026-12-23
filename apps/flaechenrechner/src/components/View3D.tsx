import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { computeProject, raumBodenVersatz } from '@core/calc';
import { disposeGroup, facesToGeometry, fitCamera, outlineFaces, prismaGeometrie, unterbauKoerper } from '@core/ui/three3d';
import { fmt2 } from '@core/format';
import { storeyElevations } from '@core/model';
import { nutzungInfo, raumNutzung } from '@core/norms';
import { logger } from '@core/platform/log';
import { useTheme } from '@core/platform/theme';
import { Ansicht3D, Legende } from '@core/ui/Ansicht3D';
import { Leerzustand } from '@core/ui/Leerzustand';
import { useEditor } from '../store/store';
import { trefferWaehlen } from '../core/auswahl3d';

const log = logger('3d');

/**
 * 3D-Ansicht der Rauminhalte: jeder BGF-Umriss als Körper vom Fußboden bis zur Dachhaut
 * bzw. Geschosshöhe – genau die Geometrie, aus der der BRI berechnet wird.
 * Koordinaten: Grundriss (x, y) + Höhe z → three.js (x, z, y), y-Achse nach oben.
 */
export default function View3D() {
  const project = useEditor((s) => s.project);
  const activeStoreyId = useEditor((s) => s.activeStoreyId);
  const selectedId = useEditor((s) => s.selectedShapeId);
  const ifcModel = useEditor((s) => s.ifcModel);
  const hostRef = useRef<HTMLDivElement>(null);
  const [explode, setExplode] = useState(false);
  const [showRooms, setShowRooms] = useState(true);
  const [showIfc, setShowIfc] = useState(true);
  const [onlyActive, setOnlyActive] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const setMainView = useEditor((s) => s.setMainView);
  const hatUmriss = project.storeys.some((st) => st.shapes.some((x) => x.kind === 'outline' && x.points.length >= 3));
  // Nutzungsgruppen der sichtbaren Räume für die Legende
  const nutzungen = useMemo(() => {
    const ids = new Set<ReturnType<typeof raumNutzung>>();
    for (const st of project.storeys) for (const x of st.shapes) if (x.kind === 'room' && !x.subtract && x.points.length >= 3) ids.add(raumNutzung(x));
    return [...ids].sort().map((id) => nutzungInfo(id));
  }, [project]);
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    content: THREE.Group;
    pickables: THREE.Object3D[];
    fitted: boolean;
  } | null>(null);

  const result = useMemo(() => computeProject(project), [project]);
  const dunkel = useTheme((s) => s.theme) === 'dunkel';

  // Grundgerüst einmalig anlegen
  useEffect(() => {
    const host = hostRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (e) {
      log.warn('3D-Ansicht nicht verfügbar', e);
      setFehler('Die 3D-Ansicht steht auf diesem Gerät nicht zur Verfügung (WebGL fehlt). Die Rauminhalte stehen rechts in der Auswertung.');
      return;
    }
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(0xf4f5f7);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
    camera.position.set(30, 25, 30);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(40, 80, 25);
    scene.add(sun);
    const content = new THREE.Group();
    scene.add(content);
    three.current = { renderer, scene, camera, controls, content, pickables: [], fitted: false };

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    // Klick (ohne Ziehen) wählt einen Körper aus
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      const hit = trefferWaehlen(rc.intersectObjects(three.current!.pickables, false), useEditor.getState().selectedShapeId);
      const st = useEditor.getState();
      if (hit?.object.userData.shapeId) {
        st.setActiveStorey(hit.object.userData.storeyId);
        st.select(hit.object.userData.shapeId);
      } else st.select(null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      disposeGroup(content);
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
  }, []);

  // Inhalt bei jeder Änderung neu aufbauen
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    disposeGroup(t.content);
    t.pickables = [];
    const elev = storeyElevations(project);
    const maxH = Math.max(...project.storeys.map((s) => s.hoehe), 3);
    const gap = explode ? maxH * 0.9 : 0;

    project.storeys.forEach((storey, i) => {
      if (onlyActive && storey.id !== activeStoreyId) return;
      const z0 = elev[i] + gap * i;
      const active = storey.id === activeStoreyId;
      for (const s of storey.shapes) {
        if (s.points.length < 3) continue;
        if (s.kind === 'outline') {
          const faces = outlineFaces(s, project, elev[i], storey.hoehe, storey);
          const color = s.subtract ? 0xc0392b : s.umschliessung === 'S' ? 0x2fa39a : 0x2a5bd7;
          const sel = s.id === selectedId;
          const geo = facesToGeometry(faces, z0);
          const mat = new THREE.MeshStandardMaterial({
            color: sel ? 0xff7a00 : color,
            transparent: true,
            opacity: sel ? 0.4 : active ? 0.38 : 0.22,
            side: THREE.DoubleSide,
            depthWrite: false,
            roughness: 0.8,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.userData = { shapeId: s.id, storeyId: storey.id };
          mesh.renderOrder = 2;
          t.content.add(mesh);
          t.pickables.push(mesh);
          const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(geo, 25),
            new THREE.LineBasicMaterial({ color: sel ? 0xb35900 : s.subtract ? 0x8e2b20 : 0x1d3f96 }),
          );
          t.content.add(edges);
          // Unterbau: Split-Level-Absenkungen und Bodenplatte unter dem Fußboden
          for (const u of unterbauKoerper(s, storey, project)) {
            const ug = prismaGeometrie(u.polygone, z0 + u.unten, z0 + u.oben);
            const um = new THREE.MeshStandardMaterial({
              color: u.art === 'sohle' ? 0x8a8f99 : color,
              transparent: true,
              opacity: active ? 0.45 : 0.25,
              side: THREE.DoubleSide,
              depthWrite: false,
              roughness: 0.9,
            });
            const umesh = new THREE.Mesh(ug, um);
            umesh.userData = { shapeId: s.id, storeyId: storey.id };
            umesh.renderOrder = 2;
            t.content.add(umesh);
            t.pickables.push(umesh);
            t.content.add(new THREE.LineSegments(new THREE.EdgesGeometry(ug, 25), new THREE.LineBasicMaterial({ color: u.art === 'sohle' ? 0x5b6068 : 0x1d3f96 })));
          }
        } else if (showRooms) {
          const sel = s.id === selectedId;
          const shape = new THREE.Shape(s.points.map((p) => new THREE.Vector2(p.x, p.y)));
          const geo = new THREE.ShapeGeometry(shape);
          geo.rotateX(Math.PI / 2); // (x, y, 0) → (x, 0, y)
          geo.translate(0, z0 + raumBodenVersatz(s, storey) + 0.02, 0);
          const mat = new THREE.MeshStandardMaterial({
            color: sel ? 0xff7a00 : s.subtract ? 0xc0392b : nutzungInfo(raumNutzung(s)).color,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: sel ? 0.95 : 0.85,
          });
          if (sel) {
            // gewählter Raum über dem durchscheinenden Körper, mit kräftigem Rand – nicht mit „Abzug“ (rot) zu verwechseln
            mat.depthTest = false;
            const rand = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xb35900, depthTest: false }));
            rand.renderOrder = 4;
            t.content.add(rand);
          }
          const mesh = new THREE.Mesh(geo, mat);
          if (sel) mesh.renderOrder = 3;
          // Raumflächen sind anwählbar wie die Körper
          mesh.userData = { shapeId: s.id, storeyId: storey.id, raum: true };
          t.content.add(mesh);
          t.pickables.push(mesh);
        }
      }
    });

    if (ifcModel && showIfc && !explode && !onlyActive) {
      for (const m of ifcModel.meshes) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(m.color[0], m.color[1], m.color[2]),
          transparent: true,
          opacity: Math.min(m.color[3], 0.35),
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 1;
        t.content.add(mesh);
      }
    }

    // Bodenraster
    const box = new THREE.Box3().setFromObject(t.content);
    if (!box.isEmpty()) {
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const gsize = Math.ceil(Math.max(size.x, size.z) * 1.6 + 4);
      const grid = dunkel ? new THREE.GridHelper(gsize, gsize, 0x4a505a, 0x30343c) : new THREE.GridHelper(gsize, gsize, 0xc9ccd2, 0xe1e3e7);
      grid.position.set(Math.round(center.x), Math.min(box.min.y, 0) - 0.01, Math.round(center.z));
      t.content.add(grid);
      if (!t.fitted) {
        fitCamera(t.camera, t.controls, box);
        t.fitted = true;
      }
    }
  }, [project, explode, showRooms, showIfc, onlyActive, activeStoreyId, selectedId, ifcModel, dunkel]);

  // Auseinanderziehen bzw. nur aktives Geschoss ändern die Ausdehnung: Kamera neu einpassen (läuft nach dem Aufbau)
  const ersterAufbau = useRef(true);
  useEffect(() => {
    if (ersterAufbau.current) {
      ersterAufbau.current = false;
      return;
    }
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explode, onlyActive]);

  // Hintergrund passend zum Farbschema
  useEffect(() => {
    three.current?.renderer.setClearColor(dunkel ? 0x1a1d22 : 0xf4f5f7);
  }, [dunkel]);

  const fit = () => {
    const t = three.current;
    if (!t) return;
    const box = new THREE.Box3();
    for (const o of t.pickables) box.expandByObject(o);
    if (box.isEmpty()) box.setFromObject(t.content);
    if (!box.isEmpty()) fitCamera(t.camera, t.controls, box);
  };

  return (
    <Ansicht3D
      flaeche={hostRef}
      name="3D-Ansicht der Rauminhalte"
      onEinpassen={fit}
      className="qu-3d"
      fehler={fehler}
      steuerung={
        <>
          <label className="toggle">
            <input type="checkbox" checked={explode} onChange={(e) => setExplode(e.target.checked)} />
            Geschosse auseinanderziehen
          </label>
          <label className="toggle">
            <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
            nur aktives Geschoss
          </label>
          <label className="toggle">
            <input type="checkbox" checked={showRooms} onChange={(e) => setShowRooms(e.target.checked)} />
            Räume
          </label>
          {ifcModel && (
            <label className="toggle" title="Importiertes IFC-Modell zum Vergleich einblenden">
              <input type="checkbox" checked={showIfc} onChange={(e) => setShowIfc(e.target.checked)} />
              IFC-Modell
            </label>
          )}
        </>
      }
      leer={
        !hatUmriss && (
          <Leerzustand
            aufFlaeche
            titel="Noch keine BGF-Umrisse"
            knoepfe={
              <button className="primary" onClick={() => setMainView('2d')}>
                Zum Grundriss
              </button>
            }
          >
            Die 3D-Ansicht zeigt die Körper, aus denen der Brutto-Rauminhalt berechnet wird. Umrisse im Grundriss zeichnen oder per IFC-Import übernehmen.
          </Leerzustand>
        )
      }
      legende={
        <Legende
          titel="Brutto-Rauminhalt"
          einklappbar
          kurz={<span className="num">{fmt2(result.total.bri.total)} m³</span>}
          eintraege={[
            { farbe: 'var(--qu-bgf)', text: 'Regelfall (R)' },
            { farbe: 'var(--qu-sonderfall)', text: 'Sonderfall (S)' },
            { farbe: 'var(--qu-abzug)', text: 'Abzug' },
            ...(showRooms ? nutzungen.map((n) => ({ farbe: n.color, text: n.kurz, title: n.label })) : []),
          ]}
        >
          <table className="summary-table">
            <tbody>
              {/* oberstes Geschoss oben – wie in der Seitenleiste */}
              {[...result.storeys].reverse().map((s) => (
                <tr key={s.storeyId} className={s.storeyId === activeStoreyId ? 'active' : ''}>
                  <td>{s.name}</td>
                  <td className="num">{fmt2(s.bri.total)} m³</td>
                </tr>
              ))}
              <tr className="strong">
                <td>Summe</td>
                <td className="num">{fmt2(result.total.bri.total)} m³</td>
              </tr>
            </tbody>
          </table>
        </Legende>
      }
    />
  );
}
