import { App } from './App';
import { zwischenstandEinrichten } from './zwischenstand';
import { appStarten } from '@core/ui/appStarten';
import './styles.css';

// ungespeicherte Arbeit der letzten Sitzung wiederherstellen, ab dann laufend sichern
zwischenstandEinrichten();
appStarten(App);
