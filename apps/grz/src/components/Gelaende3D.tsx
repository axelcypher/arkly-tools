import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { versiegelungInfo } from '@core/lageplan';
import type { Project } from '@core/model';
import { storeyElevations } from '@core/model';
import { useTheme } from '@core/platform/theme';
import { Ansicht3D, Legende } from '@core/ui/Ansicht3D';
import { disposeGroup, facesToGeometry, fitCamera, outlineFaces, prismaGeometrie, unterbauKoerper } from '@core/ui/three3d';
import type { Nachweis } from '../massNutzung';
import { einstufungOffen, flaechenDerVariante } from '../massNutzung';
import { flaechenStufen, STUFE_M } from '../flaechen3d';
import { GELAENDE, GELAENDE_MITTEL, KEIN_VOLLGESCHOSS, VOLLGESCHOSS, VOLLGESCHOSS_OFFEN } from '../planFarben';
import { useGrz } from '../store';

/**
 * 3D-Ansicht von TERRIO: Gebäude je Geschoss (Vollgeschosse grün, übrige grau), Geländeoberfläche
 * aus dem Modell bzw. die Lageplan-Flächen auf ihrer Höhe und die gemittelte Geländeoberfläche je Geschoss
 * als Bezugsebene – so lässt sich die Geschossigkeit am Hang nachvollziehen.
 * Koordinaten: Grundriss (x, y) + Höhe z → three.js (x, z, y).
 */
export default function Gelaende3D({ project, n }: { project: Project; n: Nachweis }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    content: THREE.Group;
    fitted: boolean;
    /** neu zeichnen (nur bei Änderungen – spart Rechenzeit und Akku) */
    neu: () => void;
  } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const dunkel = useTheme((s) => s.theme) === 'dunkel';
  const selectedIds = useGrz((s) => s.selectedIds);
  const [ebene, setEbene] = useState(true);
  const [gebaeude, setGebaeude] = useState(true);

  useEffect(() => {
    const host = hostRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
      return;
    }
    renderer.setPixelRatio(window.devicePixelRatio);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
    camera.position.set(30, 25, 30);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.3);
    sun.position.set(40, 80, 25);
    scene.add(sun);
    const content = new THREE.Group();
    scene.add(content);
    let zeichnen = true;
    const neu = () => {
      zeichnen = true;
    };
    controls.addEventListener('change', neu);
    three.current = { renderer, scene, camera, controls, content, fitted: false, neu };
    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      zeichnen = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    let raf = 0;
    const loop = () => {
      // update() meldet Bewegung (auch das Ausrollen der Dämpfung); gezeichnet wird nur bei Änderungen
      if (controls.update() || zeichnen) {
        zeichnen = false;
        renderer.render(scene, camera);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      controls.removeEventListener('change', neu);
      ro.disconnect();
      controls.dispose();
      disposeGroup(content);
      // WebGL-Kontext sofort freigeben (der Browser erlaubt nur wenige gleichzeitig)
      renderer.forceContextLoss();
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
  }, []);

  useEffect(() => {
    three.current?.renderer.setClearColor(dunkel ? 0x1a1d22 : 0xf4f5f7);
    three.current?.neu();
  }, [dunkel]);

  useEffect(() => {
    const t = three.current;
    if (!t) return;
    disposeGroup(t.content);
    const elev = storeyElevations(project);
    const vg = new Map(n.geschosse.map((g) => [g.storeyId, g]));

    // Gebäude
    if (gebaeude) {
      project.storeys.forEach((st, i) => {
        const g = vg.get(st.id);
        if (!g) return;
        const farbe = g.vollgeschoss ? VOLLGESCHOSS : einstufungOffen(g) ? VOLLGESCHOSS_OFFEN : KEIN_VOLLGESCHOSS;
        for (const s of st.shapes) {
          if (s.kind !== 'outline' || s.points.length < 3) continue;
          const geo = facesToGeometry(outlineFaces(s, project, elev[i], st.hoehe, st), elev[i]);
          const mat = new THREE.MeshStandardMaterial({
            color: s.subtract ? 0xc0392b : farbe,
            transparent: true,
            opacity: g.vollgeschoss ? 0.5 : 0.32,
            side: THREE.DoubleSide,
            depthWrite: false,
            roughness: 0.8,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.renderOrder = 3;
          t.content.add(mesh);
          t.content.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: g.vollgeschoss ? 0x1d6b3b : 0x5b6068 })));
          // unter dem Fußboden: abgesenkte Bereiche (Split-Level) und Bodenplatte – wie im BRI
          if (s.subtract) continue;
          for (const u of unterbauKoerper(s, st, project)) {
            const ug = prismaGeometrie(u.polygone, elev[i] + u.unten, elev[i] + u.oben);
            const um = new THREE.Mesh(
              ug,
              new THREE.MeshStandardMaterial({ color: u.art === 'sohle' ? 0x5b6068 : farbe, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9 }),
            );
            um.renderOrder = 3;
            t.content.add(um);
          }
        }
      });
    }

    // Gelände aus dem Modell
    if (project.gelaendeModell?.triangles.length) {
      const tr = project.gelaendeModell.triangles;
      const pos = new Float32Array(tr.length);
      for (let i = 0; i < tr.length; i += 3) {
        pos[i] = tr[i];
        pos[i + 1] = tr[i + 2];
        pos[i + 2] = tr[i + 1];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: GELAENDE, side: THREE.DoubleSide, transparent: true, opacity: 0.75, roughness: 1 }));
      mesh.renderOrder = 1;
      t.content.add(mesh);
    }

    // Lageplan-Flächen auf ihrer Höhe (ohne Höhe: auf der gemittelten Geländeoberfläche); überlagerte Flächen nach
    // Rang minimal versetzt und mit polygonOffset – an jeder Stelle ist die Fläche mit dem höchsten Rang sichtbar
    const stufen = flaechenStufen(n);
    for (const f of flaechenDerVariante(project)) {
      if (f.points.length < 3) continue;
      const stufe = stufen.get(f.id) ?? 0;
      const z = (f.hoehe ?? n.gelaende.hoehe) + 0.02 + stufe * STUFE_M;
      const geo = prismaGeometrie([{ aussen: f.points, loecher: [] }], z, z + 0.02);
      const sel = selectedIds.includes(f.id);
      const mat = new THREE.MeshStandardMaterial({
        color: sel ? 0xff7a00 : new THREE.Color(versiegelungInfo(f.versiegelung).color),
        transparent: true,
        opacity: f.nachbar ? 0.25 : 0.7,
        side: THREE.DoubleSide,
        roughness: 1,
        polygonOffset: true,
        polygonOffsetFactor: -stufe,
        polygonOffsetUnits: -stufe,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 2 + stufe;
      t.content.add(mesh);
    }

    // Bezugsebene: gemittelte Geländeoberfläche je Geschoss (Ring um das Gebäude)
    if (ebene) {
      const box = new THREE.Box3().setFromObject(t.content);
      const size = box.isEmpty() ? new THREE.Vector3(20, 0, 20) : box.getSize(new THREE.Vector3());
      const center = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
      const s = Math.max(size.x, size.z) * 1.4 + 6;
      const hoehen = [...new Set(n.geschosse.map((g) => Math.round(g.gelaende.mittel * 100) / 100))];
      for (const h of hoehen.length ? hoehen : [n.gelaende.hoehe]) {
        const geo = new THREE.PlaneGeometry(s, s);
        geo.rotateX(-Math.PI / 2);
        geo.translate(center.x, h, center.z);
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: GELAENDE_MITTEL, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
        t.content.add(mesh);
        const rand = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: GELAENDE_MITTEL, transparent: true, opacity: 0.4 }));
        t.content.add(rand);
      }
    }

    const box = new THREE.Box3().setFromObject(t.content);
    if (!box.isEmpty() && !t.fitted) {
      fitCamera(t.camera, t.controls, box);
      t.fitted = true;
    }
    t.neu();
  }, [project, n, ebene, gebaeude, selectedIds]);

  const einpassen = () => {
    const t = three.current;
    if (!t) return;
    const box = new THREE.Box3().setFromObject(t.content);
    if (!box.isEmpty()) fitCamera(t.camera, t.controls, box);
    t.neu();
  };

  return (
    <Ansicht3D
      flaeche={hostRef}
      name="3D-Ansicht von Gebäude, Gelände und Lageplan-Flächen"
      onEinpassen={einpassen}
      fehler={fehler ? `3D-Ansicht nicht verfügbar: Dieser Rechner bzw. Browser unterstützt WebGL nicht (${fehler}). Der Nachweis ist davon nicht betroffen.` : null}
      steuerung={
        <>
          <label className="toggle">
            <input type="checkbox" checked={gebaeude} onChange={(e) => setGebaeude(e.target.checked)} />
            Gebäude
          </label>
          <label className="toggle" title="gemittelte Geländeoberfläche entlang der Außenwände je Geschoss – Bezug für „Deckenoberkante im Mittel über Gelände“">
            <input type="checkbox" checked={ebene} onChange={(e) => setEbene(e.target.checked)} />
            Gelände im Mittel
          </label>
        </>
      }
      legende={
        <Legende
          eintraege={[
            { farbe: VOLLGESCHOSS, text: 'Vollgeschoss' },
            { farbe: KEIN_VOLLGESCHOSS, text: 'kein Vollgeschoss' },
            ...(n.geschosse.some(einstufungOffen) ? [{ farbe: VOLLGESCHOSS_OFFEN, text: 'Vollgeschoss prüfen' }] : []),
            ...(project.gelaendeModell ? [{ farbe: GELAENDE, text: 'Gelände (IFC)' }] : []),
            { farbe: `color-mix(in srgb, ${GELAENDE_MITTEL} 35%, transparent)`, text: 'Gelände im Mittel' },
          ]}
        />
      }
    />
  );
}
