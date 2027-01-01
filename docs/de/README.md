# SmartThings Local Adapter -- Dokumentation

## Inhaltsverzeichnis

1. [Funktionsweise](#1-funktionsweise)
2. [Voraussetzungen](#2-voraussetzungen)
3. [Geräteadresse ermitteln](#3-geräteadresse-ermitteln)
4. [Konfiguration](#4-konfiguration)
5. [Objekte und States](#5-objekte-und-states)
6. [Live-Aktualisierungen](#6-live-aktualisierungen)
7. [Werte schreiben](#7-werte-schreiben)
8. [Unterstützte Geräte](#8-unterstützte-geräte)
9. [Einen neuen Gerätetyp ergänzen](#9-einen-neuen-gerätetyp-ergänzen)
10. [Das Client-Zertifikat](#10-das-client-zertifikat)
11. [Fehlersuche](#11-fehlersuche)
12. [MCP- und Agenten-Hilfe](#12-mcp--und-agenten-hilfe)
13. [Gerätemanager](#13-gerätemanager)
14. [Dashboard-Karte (Web-Komponente)](#14-dashboard-karte-web-komponente)
15. [Benachrichtigungen](#15-benachrichtigungen)
16. [Systemzustand von Admin](#16-systemzustand-von-admin)
17. [Wo States verwendet werden](#17-wo-states-verwendet-werden)

---

## 1. Funktionsweise

Samsung-Hausgeräte, die mit SmartThings verbunden sind, stellen zusätzlich eine
**lokale** Schnittstelle im Netzwerk bereit. Dieser Adapter spricht das Gerät
direkt über diese Schnittstelle an und nutzt die SmartThings-Cloud **nicht**.

Technisch spricht das Gerät OCF-Ressourcen (Open Connectivity Foundation) über
CoAP, gerahmt nach RFC 8323 (CoAP over TCP), innerhalb einer mit einem
Client-Zertifikat authentifizierten TLS-1.2-Verbindung. Viele Geräte bieten
stattdessen CoAP über UDP (RFC 7252) mit DTLS 1.2 an; der Adapter unterstützt
beides. Die Werte sind als CBOR kodiert. Der Adapter

- liest die Geräteinformationen und die funktionalen Ressourcen,
- abonniert **OCF Observe**, sodass Änderungen live gepusht werden (kein
  Polling), und
- schreibt ausgewählte Einstellungen zurück an das Gerät.

Sobald das Gerät im WLAN ist, werden für diesen Adapter weder eine
Internetverbindung noch ein SmartThings-Konto benötigt.

Eine einzige Adapter-Instanz kann mehrere Geräte gleichzeitig verwalten: Du legst
sie als Liste von Geräten in den Einstellungen an.

---

## 2. Voraussetzungen

- ioBroker mit `js-controller` 8.0.2 oder neuer und `admin` 8.4.0 oder neuer.
- Das Gerät muss mit dem WLAN verbunden sein. Diese Ersteinrichtung erfolgt
  einmalig mit der SmartThings-App; danach wird die Cloud nicht mehr benötigt.
- ioBroker und das Gerät müssen im selben lokalen Netzwerk sein, und der
  OCF-Port des Geräts (Standard `49154`) muss über TCP oder UDP erreichbar sein.
  Bei UDP sollte auch Port `5683` erreichbar sein: Dort fragt der Adapter den Port ab.

---

## 3. Geräteadresse ermitteln

Der Adapter benötigt die Adresse jedes Geräts. Du kannst eine **IP-Adresse** oder
einen **Hostnamen** verwenden:

- in der Geräteliste des Routers nach dem Samsung-Gerät suchen, oder
- die SmartThings-App bzw. einen Netzwerk-Scanner verwenden, um die IP zu finden.

Es wird dringend empfohlen, dem Gerät im Router eine **feste IP / DHCP-Reservierung**
zuzuweisen (oder einen stabilen Hostnamen zu nutzen), damit sich die Adresse nach
einem Neustart nicht ändert.

---

## 4. Konfiguration

Instanz-Einstellungen des Adapters öffnen. Sie sind in einen Tab **Allgemein**
(die Geräte und die folgenden Einstellungen) und einen Tab **Benachrichtigungen**
(siehe [Abschnitt 15](#15-benachrichtigungen)) aufgeteilt. Unter **Geräte**
verwaltest du eine Liste von Geräten; mit dem **+**-Button fügst du je Gerät eine
Zeile hinzu:

| Spalte                       | Beschreibung                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Aktiv**                    | Ob dieses Gerät verbunden werden soll. Standard an.                                                           |
| **Name**                     | Anzeigename. Er wird auch zur Objekt-ID dieses Geräts (siehe unten). Bleibt er leer, wird der Host verwendet. |
| **IP-Adresse oder Hostname** | Adresse des Geräts im lokalen Netzwerk.                                                                       |
| **Port**                     | OCF-Port des Geräts. Standard `49154`. Bei UDP/DTLS fragt der Adapter das Gerät zuerst nach seinem Port.      |
| **Protokoll**                | `Automatisch` versucht erst TCP/TLS, dann UDP/DTLS. Wähle eines davon, um nur dieses zu nutzen.               |

Folgende Einstellungen gelten für alle Geräte:

| Einstellung                                      | Beschreibung                                                                                                                                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wiederverbindungsintervall (s)**               | Wartezeit in Sekunden vor dem erneuten Verbinden nach einem Verbindungsverlust.                                                                                                                                                                   |
| **Starten von Backöfen erlauben** | Standardmäßig aus. Wenn aktiv, lässt sich ein Backofen aus der Ferne starten, auch durch Skripte und Sprachassistenten. Nur nutzen, während jemand zu Hause ist. |
| **OCF-Client-UUID** (erweitert)                  | Identität, die den Geräten im Client-Zertifikat gesendet wird. Nur ändern, wenn es einen konkreten Grund gibt.                                                                                                                                    |
| **Alle Geräteressourcen protokollieren (Debug)** | Wenn aktiv, werden die rohen OCF-Ressourcen jedes Geräts nach dem Verbinden einmal ins Log geschrieben. Damit lässt sich ein nicht unterstütztes Gerät melden (siehe [Abschnitt 8](#8-unterst%C3%BCtzte-ger%C3%A4te)); danach wieder ausschalten. |

Speichern und Instanz starten. Der grün/rote Verbindungsindikator
(`info.connection`) ist an, solange mindestens ein Gerät verbunden ist; jedes
Gerät hat zusätzlich sein eigenes `<gerät>.info.connection`.

---

## 5. Objekte und States

Jedes konfigurierte Gerät erhält ein eigenes Objekt unter der Instanz, dessen
ID aus dem **Namen** abgeleitet wird (oder aus dem Host, falls kein Name gesetzt
ist). Darunter legt der Adapter einen Kanal `info` mit Geräteinformationen an
(`deviceName`, `deviceId`, `model`, `manufacturer`, `firmwareVersion`) sowie den
Verbindungsindikator `<gerät>.info.connection` und `<gerät>.info.unreach`
(wahr, solange das Gerät nicht erreichbar ist).

Zusätzlich gibt es auf Instanz-Ebene einen Gesamt-Indikator `info.connection`,
der an ist, solange mindestens ein Gerät verbunden ist.

Jede funktionale Ressource eines Geräts wird zu einem eigenen Kanal, und die
Kanäle liegen unter einem Gruppen-Ordner (`sensors`, `config`, `control`,
`diagnostics`). Die States sind also als `<gerät>.<gruppe>.<kanal>.<state>`
erreichbar. Für eine Waschmaschine zum Beispiel (`<gerät>` steht für die aus dem
Namen abgeleitete ID):

| Kanal                                          | Beispiel-States                                               |
| ---------------------------------------------- | ------------------------------------------------------------- |
| `<gerät>.sensors.operationalState`             | `state` (schreibbar: Start/Pause/Stopp), `progress`, `progressPercentage`, `remainingTime`, `remainingMinutes`, `delayEndMinutes` (Minuten als Zahl) |
| `<gerät>.control.operation`                    | `start`, `pause`, `stop` (Taster)                             |
| `<gerät>.control.course`                       | `program` (Programmwahl, schreibbar); je nach Gerät `bubbleSoak`, `preWash`, `intensive`, `extraRinse`, `quickDrive` (Sonderfunktionen, schreibbar) |
| `<gerät>.config.washer`                        | `waterTemperature`, `spinLevel`, `rinseCycles` (schreibbar)   |
| `<gerät>.sensors.kidsLock`                     | `kidsLock`                                                    |
| `<gerät>.sensors.drumClean`                    | `drumCleanRemaining` (Waschgänge bis zur nächsten empfohlenen Trommelreinigung), `drumCleanLastCleaned` (Zeitpunkt der letzten Trommelreinigung) – nur bei Geräten, die diese Werte melden |
| `<gerät>.sensors.power`                        | `power` (`On`/`Off`; schreibbar, sofern das Modell es unterstützt) |
| `<gerät>.sensors.energy`                       | `instantaneousPower` (W; leer, wenn das Modell sie nicht misst), `cumulativePower` (Wh) |
| `<gerät>.diagnostics.remoteControl`            | `value` – Smart Control an/aus (schreibgeschützt)             |
| `<gerät>.diagnostics.alarms`                   | `items` – aktive Störungen (sofern vorhanden)                 |
| `<gerät>.diagnostics.information`              | rohe Informationsdaten                                        |

Bei einem Geschirrspüler sind `control.operation`, `sensors.operationalState` (mit
`delayStartMinutes` statt `delayEndMinutes`), `sensors.kidsLock`,
`sensors.power`, `sensors.energy` und die Kanäle unter `diagnostics` gleich. Dazu kommen:

| Kanal               | Beispiel-States                                                                |
| ------------------- | ------------------------------------------------------------------------------ |
| `config.dishwasher` | `sanitize`, `speedBooster`, `selectedZone`, `rinseLevel` (schreibbar)          |
| `control.course`    | `program` (Code des Programms; bei der Reihe DW8700B, z. B. DW60BG750, mit Namen und schreibbar), `autoDoorRelease`, `sound` (nur lesbar) |
| `sensors.water`     | `cumulativeWater` (ml)                                                         |

Das Programm und, wenn das Modell es verlangt, auch die vier Einstellungen werden nur
gesendet, solange die intelligente Steuerung (Smart Control) am Gerät eingeschaltet ist.

Das **Starten eines Backofens** muss zuerst in den Instanzeinstellungen erlaubt werden
(„Starten von Backöfen erlauben“). Wähle unter `control.cooking` die Betriebsart (`mode`),
die Temperatur (`temperature`, °C) und die Dauer (`duration`, Minuten); sie werden nur für
den nächsten Start gemerkt, gesendet wird noch nichts. Setze dann `control.cooking.start` auf
`true`. Der Adapter sendet den Start nur, wenn die Fernsteuerung an, die Tür geschlossen und
der Ofen im Leerlauf ist und die Werte in den Grenzen liegen, die der Ofen für die
Betriebsart meldet; sonst steht im Log, was fehlt. `control.cooking.stop` stoppt den Ofen
jederzeit. Auch `sensors.mode.lamp` (Licht) und `sensors.mode.sound` (Ton) sind schaltbar.
Pausieren und Ändern im laufenden Betrieb werden nicht unterstützt. Das Starten ist mit
diesem Adapter noch an keinem echten Backofen bestätigt: Bleib beim Ausprobieren am Gerät.

Ein Backofen meldet keine Programmphase, deshalb gibt es
keine Benachrichtigungen über Start und Ende. Seine Sensor-Kanäle sind `sensors.operationalState`,
`sensors.temperature` (`desired`, `current`), `sensors.mode` (`mode`, `supportedModes`,
`lamp`, `sound`), `sensors.door` (`openState`), `sensors.power`, `sensors.kidsLock` und die
Kanäle unter `diagnostics`.

States, für die der Adapter keine spezifischen Metadaten hat, werden trotzdem
schreibgeschützt angelegt: einfache Werte als Rolle `text`, strukturierte Daten
als Rolle `json`.

---

## 6. Live-Aktualisierungen

Der Adapter registriert auf jeder gelesenen Ressource ein **OCF Observe**. Das
Gerät pusht dann bei jeder Änderung eine Benachrichtigung, und der Adapter
aktualisiert den entsprechenden State sofort (mit `ack = true`). Es gibt kein zu
konfigurierendes Abfrageintervall.

Einzelne Ressourcen pusht das Gerät nicht über Observe – darunter die
intelligente Steuerung (`diagnostics.remoteControl.value`). Diese werden daher
regelmäßig nachgelesen, damit ihr Status Änderungen am Gerät folgt.

Bricht die Verbindung ab, wartet der Adapter das eingestellte
Wiederverbindungsintervall ab und verbindet sich erneut, wobei alle Ressourcen
neu gelesen und neu beobachtet werden.

---

## 7. Werte schreiben

Zum **Starten**, **Pausieren** und **Stoppen** einer Waschmaschine oder eines
Geschirrspülers schreibst du `true` auf die Taster `start`, `pause` und `stop` unter
`control.operation`.

Schreibbare States (bei einer Waschmaschine: `sensors.operationalState.state`
zum **Starten** (`Run`), **Pausieren** (`Pause`) und **Stoppen** (`Ready`),
`control.course.program` zur **Programmwahl** sowie `waterTemperature`,
`spinLevel`, `rinseCycles`) lassen sich wie jeder andere ioBroker-State setzen.
Wird ein solcher State gesetzt, sendet der Adapter den neuen Wert an das Gerät
(CoAP POST); bei Erfolg wird der State mit `ack = true` bestätigt.

> **Smart Control (Fernsteuerung):** Starten, Pausieren, Stoppen **und die
> Sonderfunktionen** akzeptiert das Gerät nur, wenn die Fernsteuerung („Smart
> Control") aktiviert ist. Ist sie aus, protokolliert der Adapter einen Hinweis
> und sendet den Befehl nicht. Den aktuellen Zustand zeigt
> `diagnostics.remoteControl.value`; dieser State ist **schreibgeschützt**: Smart
> Control lässt sich nicht über das Netzwerk einschalten (ein Schreiben wird vom
> Gerät zwar bestätigt, aber ignoriert), sondern muss **am Gerät selbst**
> aktiviert werden.

> **Ein-/Ausschalten (`power`):** Manche Modelle ignorieren das Schreiben von
> `power` (sie melden `isModelSettingPowerOnOff: false`). Erkennt der Adapter
> das, bleibt `sensors.power.power` schreibgeschützt und zeigt nur den Zustand
> an; andernfalls schaltet `On`/`Off` das Gerät ein und aus.

> **Sonderfunktionen (`bubbleSoak`, `preWash`, `intensive`, `extraRinse`,
> `quickDrive`):** Blasen-Einweichen, Vorwäsche, Intensiv, Extra-Spülen und
> QuickDrive werden nur angelegt, wenn das Gerät sie meldet. Sie werden wie
> Start/Pause/Stopp nur bei aktiviertem Smart Control akzeptiert, und das Gerät
> nimmt ein Einschalten nur an, wenn das gewählte Programm die Funktion
> unterstützt – andernfalls wird das Schreiben abgelehnt und protokolliert.

Für Einstellungen mit einer festen Menge erlaubter Werte füllt der Adapter die
`states`-Liste des States aus der geräteeigenen Ressource der „unterstützten
Werte", sodass Clients ein Auswahlfeld mit genau den vom Gerät akzeptierten
Werten anbieten können.

> Es können nur Werte geschrieben werden, die das Gerät in seinem aktuellen
> Modus tatsächlich akzeptiert. Ein abgelehntes Schreiben wird protokolliert und
> der State nicht bestätigt.

---

## 8. Unterstützte Geräte

Der Adapter benötigt für jede Gerätefamilie eine Ressourcen-Map. Aktuell
unterstützt:

| Gerätetyp     | OCF-Typ        |
| ------------- | -------------- |
| Waschmaschine | `oic.d.washer` |
| Geschirrspüler | `oic.d.dishwasher` |
| Backofen | `oic.d.oven` |

Wird dein Gerät nicht erkannt, verbindet sich der Adapter trotzdem und stellt die
Geräteinformationen bereit, jedoch keine funktionalen States. Bitte sende einen
**Gerätebericht**, damit die Unterstützung ergänzt werden kann:

1. Das Gerät einschalten und warten, bis es verbunden ist.
2. Im [Gerätemanager](#13-gerätemanager) auf der Karte des Geräts auf
   **Gerätebericht erstellen** klicken. Der Adapter liest alles, was das Gerät
   anbietet; er liest nur und ändert nichts. Das kann bis zu zwei Minuten dauern.
3. Auf **Kopieren** klicken und den Text in das
   [Formular für Geräteberichte](https://github.com/patricknitsch/ioBroker.smartthings-local/issues/new?template=device_report.yml)
   einfügen.

Seriennummern, Netzwerk- und Kontodaten werden aus dem Bericht entfernt. Bitte sieh
den Text trotzdem durch, das Issue ist öffentlich. Ein Bot prüft den Bericht und
antwortet im Issue, z. B. wenn er unvollständig ist.

Verbindet sich der Adapter gar nicht, nutze dasselbe Formular und wähle bei der
Verbindung „No". Geräte, die nur die ältere Schnittstelle auf Port 8888 anbieten
oder statt eines Zertifikats einen Pre-Shared Key verlangen, werden noch nicht
unterstützt.

---

## 9. Einen neuen Gerätetyp ergänzen

Die Gerätetypen liegen modular im Ordner `lib/deviceTypes/`: ein Modul je
Gerätefamilie. Gemeinsame Bausteine stehen in `lib/deviceTypes/shared.js`
(Präfix, Gruppen, Schreib-/Lese-Helfer und die Typdefinitionen `PropMeta`,
`ResourceDef`, `DeviceTypeDef`); `lib/deviceTypes/index.js` ist die
Registrierung, die alle Module einsammelt und den passenden Gerätetyp zum
gemeldeten OCF-Typ findet. Ein neues Gerät ist damit **eine neue Datei plus
eine Zeile**.

**1. Das Gerät auslesen.** Das Gerät einmal verbinden; sein `/oic/d` meldet
den OCF-Gerätetyp in `rt` (z. B. `oic.d.washer`). Aus dem Gerätebericht (siehe
[Abschnitt 8](#8-unterstützte-geräte)) gehen die Pfade und
Eigenschaftsschlüssel hervor.

**2. Ein Gerätemodul anlegen.** Eine Datei `lib/deviceTypes/<typ>.js`
erstellen (z. B. `dryer.js`), die eine `DeviceTypeDef` exportiert. Sie
listet auf:

- `rt`: die OCF-Gerätetypen, auf die das Modul reagiert (ein Array);
- `resources`: je funktionale Ressource den OCF-Pfad (`/<name>/vs/0`), den
  ioBroker-Kanal, die Gruppe (`sensors`, `config`, `control`,
  `diagnostics`) und – optional – die Metadaten je Eigenschaft (`PropMeta`:
  Rolle, Typ, ob schreibbar, die zugehörige `supported*`-Liste bzw. feste
  `states`, ein `writeToken`/`readToken` für Werte, die als Token in einem
  Options-Array stehen).

`lib/deviceTypes/washer.js` dient als Vorlage.

**3. Das Modul registrieren.** In `lib/deviceTypes/index.js` das Modul oben
importieren und in die Liste `DEVICES` aufnehmen. Die Zuordnung OCF-Typ →
Definition baut `index.js` automatisch aus dem `rt`-Feld jedes Moduls; eine
eigene Tabelle ist nicht mehr nötig.

**4. Einen Unit-Test ergänzen.** Neben dem Modul eine Datei
`lib/deviceTypes/<typ>.test.js` anlegen (siehe `washer.test.js`), die die
Definition prüft.

Die vom Gerät gemeldeten Eigenschaftsschlüssel verwenden das Präfix
`x.com.samsung.da.`, das für die ioBroker-State-ID entfernt wird.

---

## 10. Das Client-Zertifikat

Beim ersten Start erzeugt der Adapter ein selbstsigniertes Client-Zertifikat und
legt es im Instanz-Datenverzeichnis ab (`client.key` / `client.pem`). Das Gerät
akzeptiert dieses Zertifikat und gewährt lokalen Zugriff; die Identität ist die
OCF-UUID aus den Einstellungen. Bei späteren Starts wird das Zertifikat
wiederverwendet.

---

## 11. Fehlersuche

- **„No devices configured":** Es ist kein Gerät angelegt. Unter **Geräte**
  mindestens eine Zeile mit IP-Adresse oder Hostname hinzufügen.
- **`<gerät>.info.connection` bleibt rot:** Adresse und Port des Geräts prüfen und
  sicherstellen, dass das Gerät im Netzwerk erreichbar ist.
- **Verbindet, aber es erscheinen nur `info`-States:** der Gerätetyp wird noch
  nicht unterstützt (siehe [Abschnitt 8](#8-unterstützte-geräte)); bitte das
  Gerät melden.
- **Ein Schreiben hat keine Wirkung:** das Gerät akzeptiert den Wert in seinem
  aktuellen Zustand evtl. nicht (z. B. während ein Programm läuft). Adapter-Log
  prüfen.
- **Verbindung bricht wiederholt ab:** dem Gerät eine feste IP geben und den
  WLAN-Empfang prüfen; der Adapter verbindet sich automatisch neu.

---

## 12. MCP- und Agenten-Hilfe

Der Adapter beantwortet die Nachricht `help` (`common.supportedMessages.help`).
Agenten wie [pi-agent](https://github.com/sadam6752-tech/ioBroker.pi-agent#commands-to-other-adapters)
lesen sie mit ihrem Werkzeug `adapter_help` und erfahren, wie die Geräte im
Objektbaum erscheinen, welche States sie lesen und schreiben können und worauf zu
achten ist. Der Befehl liest nur.

```javascript
sendTo('smartthings-local.0', 'help', {}, response => log(response.help));
```

Die Antwort enthält den Text `help` und die Liste `commands` (`help`, `getHealth`,
`getStateUsages` und `getWashers`, alle mit `write: false`). Die Geräte werden über ihre schreibbaren
States (z. B. `<gerät>.config.washer.waterTemperature`) mit `ack: false` gesteuert.

---

## 13. Gerätemanager

Im ioBroker-Admin die Adapter-Instanz öffnen und zum Reiter **Gerätemanager**
wechseln. Jedes konfigurierte Gerät erscheint als kompakte Karte mit:

- seinem **Verbindungsstatus**: Das Geräte-Icon trägt ein kleines
  Online/Offline-Badge (grün verbunden, grau getrennt), und die Karte wird rot,
  wenn das Gerät offline ist,
- **Live-Anzeigen** der aktuellen Werte, darunter die **intelligente Steuerung**
  (Smart Control), Zustand, Betrieb, Fortschritt, Restzeit, Waschtemperatur,
  Schleuderdrehzahl, Spülgänge und Kindersicherung,
- Aktionen zum **Starten/Pausieren/Stoppen**; die Farben zeigen den Zustand:
  Starten ist grün, wenn es ausgeführt werden kann, sonst rot, Pause ist blau,
  Stopp ist rot. Starten, Pausieren und Stoppen sind nur bei aktiver Smart
  Control möglich,
- einem **Smart-Control**-Icon (grün an, rot aus): ein Klick zeigt den Status;
  es ist schreibgeschützt, Smart Control muss am Gerät selbst aktiviert werden,
- einer **Allgemeine-Funktionen**-Aktion: ein Dialog mit je einer Auswahl für
  Programm, Waschtemperatur, Schleuderdrehzahl und Spülgänge (nur die vom Gerät
  erlaubten Werte); das **Ein-/Ausschalten** erscheint als eigenes Icon, wenn das
  Modell es unterstützt,
- einer **Sonderfunktionen**-Aktion (nur wenn das Gerät sie meldet): ein Dialog
  mit je einem Schalter für Blasen-Einweichen, Vorwäsche, Intensiv, Extra-Spülen
  und QuickDrive; wie Start/Pause/Stopp nur bei aktiver Smart Control,
- einer Aktion **Gerätebericht erstellen**: liest alle Daten des Geräts für ein
  Issue auf GitHub (siehe [Abschnitt 8](#8-unterstützte-geräte)),
- einer **Umbenennen**-Aktion und einer **Mehr**-Schaltfläche mit einer kompakten
  Liste aller Geräteinformationen.

Die Karten folgen dem Gerät live, da die Anzeigen die States direkt lesen. Eine
Einstellung hier zu schreiben ist dasselbe wie den entsprechenden State mit
`ack: false` zu setzen.

---

## 14. Dashboard-Karte (Web-Komponente)

Der Adapter bringt eine Web-Komponente **Waschmaschine** mit, die sich als Karte
in das Admin-Dashboard (und andere Hosts, die Web-Komponenten einbinden) einfügen
lässt. Sie sieht aus wie die Kacheln von devices und zeigt dasselbe wie die
Gerätemanager-Karte:

- Name, Zustand, Programm und **Status-Icons** (intelligente Steuerung, Betrieb,
  Kindersicherung); groß die Restzeit (oder der Zustand, wenn nichts läuft) und
  unten ein Fortschrittsbalken. Die Kachel ist getönt, solange ein Programm
  läuft, und rot, wenn das Gerät getrennt ist,
- die aktuellen **Werte** (Zustand, Betrieb, Restzeit, Fortschritt,
  Waschtemperatur, Schleuderdrehzahl),
- Schaltflächen zum **Starten/Pausieren/Stoppen** (Farben wie im Gerätemanager)
  und ein **Smart-Control**-Icon (grün an, rot aus) mit Statushinweis, ein
  **Allgemeine-Funktionen**-Icon mit einem Dialog für Programm, Waschtemperatur,
  Schleuderdrehzahl und Spülgänge, ein **Sonderfunktionen**-Icon (sofern das
  Gerät sie meldet) mit einem Dialog für Blasen-Einweichen, Vorwäsche, Intensiv,
  Extra-Spülen und QuickDrive sowie eine **Umbenennen**-Aktion,
- **Details** (Klick auf die Kachel) mit allen Geräteinformationen; dort erscheinen auch
  die Trommelreinigungs-Werte (fällig in … Waschgängen, letzte Reinigung), sofern
  das Gerät sie meldet.

| Größe | Aufteilung |
|---|---|
| 1×1 | Symbol, Status-Symbole, großer Wert, Name, Status; Verlauf als blasse Linie dahinter |
| 2×½ | alles in einer Zeile |
| 2×1 | dazu die Werte und Funktionen |
| 1×2, 2×2 | dazu ein Diagramm mit Achsen (ohne Verlauf bekommen die Werte den Platz) |
| Höhe nach Inhalt | in Hosts, die `autoHeight` unterstützen |

Ein Klick auf die Kachel öffnet die Details: Funktionen, alle Werte und der Verlauf jedes Zahlenwerts (1 h bis 7 Tage, blätterbar), darunter die Geräteinformationen.
Der Verlauf kommt vom Standard-History-Adapter von ioBroker (Systemeinstellungen). Zeichnet er den Datenpunkt nicht auf, bleibt die Linie weg.

Das Gerät meldet seine Leistung nicht zuverlässig. Steckt es an einer Messdose, in den
Einstellungen deren Leistung als **Anderer Datenpunkt für den Verlauf** wählen.

In den Einstellungen der Karte die **Instanz** wählen; das **Gerät** kann leer
bleiben, dann wird das erste Gerät der Instanz angezeigt. Schreibende Aktionen
sind gesperrt, solange das Gerät getrennt ist.

---

## 15. Benachrichtigungen

Der Adapter meldet wichtige Ereignisse über das **ioBroker-Benachrichtigungssystem**.
Solche Benachrichtigungen erscheinen in der Admin-Oberfläche und werden von einem
konfigurierten Messaging-Adapter (z. B. Telegram, Pushover, E-Mail) weitergeleitet,
sofern dieser für die Weiterleitung eingerichtet ist.

Gemeldet werden:

| Ereignis | Wann | Schweregrad |
|---|---|---|
| **Programm gestartet** | der Fortschritt verlässt den Leerlauf (mit Angabe der Laufzeit) | Info |
| **Programm fertig** | der Fortschritt des Geräts erreicht „Finish" | Info |
| **Fehler oder Störung** | das Gerät meldet einen Alarm (`/alarms/vs/0`), ausgenommen Hinweise eines Geschirrspülers (Salz oder Klarspüler leer, Tür offen) | Alarm |
| **Gerät offline/online** | die Verbindung zum Gerät bricht ab oder kommt zurück | Info |
| **Kindersicherung** | der Wert der Kindersicherung ändert sich | Info |

Jede Kategorie lässt sich in den Instanzeinstellungen unter
**Benachrichtigungen** einzeln ein- oder ausschalten (Standard: alle aktiv). Beim
Verbinden eines Geräts wird für dessen Anfangszustand keine Benachrichtigung
ausgelöst; gemeldet werden nur anschließende Änderungen.

Mit der Option **ioBroker-Benachrichtigungssystem verwenden** (Standard: an) lässt
sich die Nutzung des ioBroker-Benachrichtigungssystems abschalten. Ist sie aus,
gehen die ausgewählten Ereignisse nur noch an die unten gewählten
Benachrichtigungs-Anbieter (sofern aktiviert).

### Anbieter auswählen

Zusätzlich zum ioBroker-Benachrichtigungssystem kann der Adapter dieselben
Meldungen **direkt an einen Messaging-Adapter** senden. Dazu in den
Einstellungen unter **Benachrichtigungs-Anbieter** die Option **Benachrichtigungen
aktivieren** einschalten und die gewünschten Anbieter (Telegram, Pushover,
WhatsApp, E-Mail, Signal, Matrix, Synology Chat) markieren.

Je Anbieter lässt sich die **Instanz** wählen. Bleibt die Auswahl leer, nimmt der
Adapter automatisch die erste laufende Instanz des jeweiligen Adapters – es muss
also keine Instanznummer angegeben werden. Die ausdrückliche Auswahl ist vor
allem dann nützlich, wenn **mehrere Instanzen** eines Messaging-Adapters laufen
und die Meldungen an eine bestimmte gehen sollen. Optionale Felder (z. B.
Telegram-Benutzer/Chat-ID, E-Mail-Empfänger, Synology-Chat-Kanal) werden, sofern
gesetzt, mitgesendet.

---

## 16. Systemzustand von Admin

Der Adapter beantwortet die Nachricht `getHealth`
(`common.supportedMessages.health`). Admin fragt sie bei seiner gründlichen
Prüfung, zeigt die Befunde auf der Seite „System health“ und meldet einen Fehler
als ioBroker-Benachrichtigung. Die Antwort enthält nur, was Admin nicht selbst
sieht, und entsteht aus dem, was der Adapter schon weiß, ohne Anfrage an ein
Gerät. Geräte ohne Verbindung (`<gerät>.info.connection`) meldet Admin selbst.

| Prüfung | Schwere | Wann |
| --- | --- | --- |
| `noDevices` | Fehler | Es ist kein Gerät eingerichtet |
| `certificateFailed` | Fehler | Das Client-Zertifikat konnte nicht erzeugt oder gelesen werden |
| `unsupportedDevice` | Warnung | Ein verbundenes Gerät hat einen unbekannten Typ (ein Befund je Gerät, Link zu den Issues) |
| `deviceFault` | Fehler | Ein verbundenes Gerät meldet eine Störung in `/alarms/vs/0` (ein Befund je Gerät) |

Ein Befund verschwindet, sobald der Zustand vorbei ist.

```javascript
sendTo('smartthings-local.0', 'getHealth', { lang: 'de' }, findings => log(JSON.stringify(findings)));
```

## 17. Wo States verwendet werden

Der Adapter beantwortet die Nachricht `getStateUsages`
(`common.supportedMessages.stateUsages`) für den Objekte-Tab von Admin
(„Verwendung“). Der einzige fremde State der Einstellungen ist der
`message`-State der Synology-Chat-Instanz der Benachrichtigungen
(`<instanz>.<kanal>.message`, ohne Kanal `<instanz>.#.message`), gemeldet, wenn
die Instanz eingetragen ist. Ist der Adapter gestoppt, gibt der js-controller ab
8.0.1 dieselbe Antwort mit `lib/stateUsagesCollector.js`
(`common.stateUsagesCollector`).
