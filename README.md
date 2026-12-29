# Blind Booking – Google Flights (Chrome Extension)

Eine schlanke Manifest-V3-Browser-Extension für **Blind Booking** in Google Flights & Explore.

**Repository:** [github.com/domiCode123/blind-booking-flights](https://github.com/domiCode123/blind-booking-flights)

## Features
- **Explore-Karte ausblenden:** Verdeckt die Google-Maps-Fläche (`.gm-style`) samt Overlay, damit Pin-Positionen kein Ziel verraten.
- **Whitelist für die Explore-Liste:** Zeigt links nur die Städte an, die ihr vorher selbst geprüft und im Popup freigegeben habt (Groß-/Kleinschreibung und Umlaute/Akzente werden normalisiert, z. B. `Palma` findet auch `Palma de Mallorca`).
- **Ziele, Bilder & Flugzeiten verbergen:** Blendet Stadtnamen (ersetzt durch `Überraschung #1`, `#2` …), Vorschaubilder, Tooltips/`aria-label`, Tab-Titel sowie Flugzeiten, Flugdauer und IATA-Codes aus.
- **Reihenfolge mischen:** Durchmischt die erlaubten Explore-Karten zufällig.
- **Zufälliges Ziel öffnen:** Ein Button im Popup klickt eine zufällige erlaubte Karte an.

## Installation in Chrome
1. Öffne `chrome://extensions` in Chrome.
2. Aktiviere oben rechts den **Entwicklermodus**.
3. Klicke auf **Entpackte Erweiterung laden** und wähle diesen Ordner (`blind-booking-flights`) aus.
4. Öffne Google Flights Explore (`https://www.google.com/travel/explore`).

## Empfohlener Ablauf
1. **Städte prüfen (Setup):** Deaktiviere im Popup kurz **Blind Mode aktiv**, prüfe die möglichen Städte in Ruhe und trage deine erlaubten Städte ins Whitelist-Feld ein (eine pro Zeile oder per Komma getrennt).
2. **Whitelist speichern** und **Nur erlaubte Ziele anzeigen** aktivieren.
3. **Blind Mode aktiv** wieder einschalten – Karte, Bilder, Stadtnamen und Flugzeiten sind verdeckt, und links bleiben nur eure erlaubten Ziele als `Überraschung #1`, `#2` … sichtbar.
4. Ein Ziel auswählen (oder im Popup auf **Zufälliges Ziel öffnen** klicken).

## Hinweis
Google ändert gelegentlich das DOM von Google Flights. Falls einzelne Karten oder Zeitfelder noch durchrutschen, lassen sich die Erkennungsregeln direkt in `content.js` (`getExploreCards`, `extractCityFromCard`, `maskCardTextNodes`) anpassen.

## Datenschutz / Wichtiger Hinweis
In dieses Repository dürfen **NIE** persönliche Daten (z. B. echte Namen, E-Mail-Adressen, Buchungsnummern, Passwörter, API-Keys oder lokale Dateipfade) eingecheckt oder gespeichert werden.
