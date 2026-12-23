import { App } from './App';
import { vorDemSchliessenAnmelden } from './ausstehend';
import { appStarten } from '@core/ui/appStarten';
import './styles.css';

// vor dem Schließen, Andocken oder Update-Neustart laufendes Schreiben abwarten (Projektdatei, Formular, Dokumente)
appStarten(App, vorDemSchliessenAnmelden);
