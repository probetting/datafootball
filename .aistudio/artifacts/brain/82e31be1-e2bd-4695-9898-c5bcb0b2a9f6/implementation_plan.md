# QuotaPPG — Quote Asian Apertura/Chiusura e Filtro Campionati Personalizzato

Estensione di **QuotaPPG** per affiancare alle statistiche PPG delle ultime 5 partite e alle quote 1X2 anche le **quote Asian Handicap di Apertura e Chiusura** (linea spread e quote Casa/Ospite con segnalazione dei cambi di linea, ispirate ad AsianOdds di ScoreTrend) e un **selettore campionati a spunta salvato**, così da visualizzare esclusivamente le competizioni di proprio interesse.

## User Review & Critical Decisions

> [!IMPORTANT]
> Le scelte confermate sono state integrate nel progetto mantenendo intatte tutte le funzionalità esistenti (ricerca squadra/lega, PPG Generale e Casa/Trasferta, quote 1X2 e pannello dettagli). Approva il piano per procedere all'implementazione.

- **Mercato Asian in Tabella (Confermato)**: Visualizzazione dedicata a **Solo Asian Handicap (linea e quote Casa/Ospite)** sia in **Apertura** (Start) sia in **Chiusura / Attuale** (Current), disposta su un'unica riga compatta per partita nello stile immediato di ScoreTrend.
- **Filtro Campionati all'Avvio (Confermato)**: **Lista campionati salvata e personalizzabile con spunte (checkbox)**. L'app non mostrerà più l'intero elenco mondiale indiscriminato, ma filtrerà il palinsesto mostrando solo i campionati spuntati dall'utente e memorizzati automaticamente nel browser (pre-inizializzati al primo accesso con le principali leghe europee, modificabili in qualsiasi momento).
- **Analisi Movimenti Asian (Confermato)**: **Evidenziazione del cambio di spread tra apertura e chiusura** (es. passaggio da `-0.25` a `-0.50` o inversione di favorita), accompagnata dal calcolo dello scostamento di linea (`Δ Spread`) e dalla possibilità di filtrare/ordinare le partite con variazione di spread attiva.

---

## 1. Overview & Core Concept

- **Cosa Aggiunge**:
  1. **Sezione Asian Handicap Apertura & Chiusura**: Per ogni partita mostra la linea principale di apertura (`Spread Ap.`, quote `1` e `2`) e la linea attuale/di chiusura (`Spread Ch.`, quote `1` e `2`), mettendo in risalto variazioni di spread che indicano flussi di mercato significativi (*smart money*).
  2. **Gestione Campionati con Spunte**: Un pannello e selettore multi-scelta che permette di spuntare esattamente quali campionati seguire stabilmente (es. Serie A, Serie B, Premier League, Champions League), nascondendo tutto il rumore dei tornei minori o giovanili.
- **Valore Principale**: Unisce in una sola riga orizzontale forma reale (PPG ultime 5), valutazione tradizionale (1X2) e movimento del mercato asiatico (Apertura → Chiusura Asian Handicap), limitata rigorosamente ai campionati scelti dall'utente.

---

## 2. User Experience & Visual Design

### Flussi Utente Aggiornati
1. **Selezione e Salvataggio Campionati ("I Miei Campionati")**:
   - All'apertura vengono mostrate solo le partite appartenenti ai campionati con spunta attiva salvati dall'utente (al primo utilizzo: preset dei principali campionati europei, subito personalizzabile).
   - Nella barra laterale (e tramite pulsante rapido su mobile/toolbar) ogni campionato presenta una **casella di spunta**: attivando o disattivando una lega, la lista viene salvata istantaneamente per tutte le visite future (usando l'identificativo stabile Nazione + Campionato, così rimane valida cambiando data tra Ieri, Oggi e Domani).
   - Comandi rapidi inclusi nel selettore: **Cerca campionato**, **Solo Selezionati / Mostra Tutti per modificare**, **Preset Top Campionati** e **Deseleziona tutti**.
2. **Lettura Immediata Asian Handicap (Apertura → Chiusura)**:
   - Nella griglia principale vengono introdotte due colonne strutturate e compatte accanto alle quote 1X2:
     - **AH Apertura**: Linea spread iniziale riferita alla squadra di casa (es. `-0.50`, `+0.25`, `0.00`) accompagnata dalle quote decimali Casa e Ospite (`1.92 · 1.98`).
     - **AH Chiusura / Attuale**: Linea spread corrente/di chiusura e relative quote Casa e Ospite (`1.85 · 2.05`), con indicatore esplicito quando lo spread si è mosso rispetto all'apertura.
3. **Evidenziazione Cambio Spread**:
   - Quando la linea di chiusura differisce da quella di apertura (es. `-0.25 → -0.50`, ovvero `Δ -0.25` a favore della squadra di casa, oppure `+0.25` a favore dell'ospite), la cella Asian mette in risalto il nuovo spread con etichetta testuale chiara (`Spread -0.25 → -0.50`) e colore semantico dedicato, senza affidarsi mai al solo colore.
   - Nella barra strumenti viene aggiunto un interruttore rapido **Solo Cambio Spread AH** per isolare con un clic tutte le partite del giorno in cui i bookmaker asiatici hanno spostato la linea di handicap.
4. **Approfondimento nel Cassetto Laterale**:
   - Cliccando una partita, il cassetto dettagli mostra il confronto completo **Asian Handicap Apertura vs Chiusura** (variazione linea, variazione quote Casa/Ospite, bookmaker asiatico di riferimento) insieme alle quote 1X2, Over/Under 2.5, Goal/NoGoal e alle ultime 5 gare disputate.

### Identità Visiva, Tipografia e Disciplina Tabellare
- **Continuità Estetica**: Mantiene il design editoriale-analitico su sfondo neutro chiaro (`#F8FAFC` / `#FFFFFF`), singola elevazione con bordi da `1px` (`#E2E8F0`), zero pillole decorative per metadati statici e piena leggibilità su desktop (`1440px+`).
- **Allineamento Tabellare (`JetBrains Mono` + `tabular-nums`)**: Tutte le linee Asian (`0.00`, `-0.25`, `-0.50`, `-0.75`, `+0.50`), le quote di apertura/chiusura e i PPG utilizzano cifre tabellari a larghezza fissa per garantire un incolonnamento verticale perfetto tra apertura e chiusura.
- **Semantica Cambio Linea**:
  - *Rinforzo Casa* (es. da `-0.25` a `-0.50`): testo smeraldo scuro (`#047857`) con indicazione esplicita della direzione.
  - *Rinforzo Ospite* (es. da `-0.50` a `-0.25` o da `0.00` a `+0.25`): testo blu reale (`#1D4ED8`) con indicazione esplicita.
  - *Inversione di Favorita* (cambio di segno tra apertura e chiusura, es. da `-0.25` a `+0.25`): evidenziazione ambra scura (`#B45309`) con dicitura `Inversione`.

---

## 3. Key Product Decisions & Trade-Offs

- **Decisione 1: Motore Dati Ibrido AsianOdds ScoreTrend + Feed Asian Handicap Diretto**
  - *Approccio Scelto*: Il server interroga `asianodds.scoretrend.net` per estrarre linee e quote di apertura/chiusura dei bookmaker asiatici (abbinando i match per nomi squadre normalizzati e orario di calcio d'inizio) e, in parallelo, estrae l'intero mercato `ASIAN_HANDICAP` (linee principali di apertura e chiusura con quote Casa/Ospite) dai feed quote di Flashscore per ogni singolo evento.
  - *Perché*: ScoreTrend può non coprire alcuni campionati secondari o applicare filtri anti-bot sulle richieste cloud; combinando ScoreTrend con il calcolo della linea principale `ASIAN_HANDICAP` di apertura e chiusura dai feed diretti dell'evento, l'utente ottiene copertura reale e continua su tutti i campionati selezionati senza buchi di dati.

- **Decisione 2: Chiave di Salvataggio Campionati Stabile per Nazione + Nome Lega**
  - *Approccio Scelto*: Salvare la selezione delle spunte campionati usando una chiave normalizzata `nazione::campionato` (es. `italia::serie a`, `inghilterra::premier league`) in `localStorage`, invece di un ID temporaneo di giornata.
  - *Perché*: Permette al filtro campionati salvato di funzionare automaticamente anche cambiando giorno (Ieri, Oggi, Domani) o riaprendo l'app nei giorni successivi: se un campionato spuntato non ha partite oggi ma ne ha domani, rimane memorizzato tra le preferenze dell'utente.

- **Decisione 3: Idratazione Prioritaria sui Campionati Spuntati**
  - *Approccio Scelto*: Passare o dare priorità lato client/server alle partite appartenenti ai campionati spuntati dall'utente durante il caricamento di PPG e quote Asian.
  - *Perché*: Riducendo il perimetro ai soli campionati desiderati, il caricamento di PPG e quote Apertura/Chiusura diventa ancora più rapido e mirato.

---

## 4. Technical Architecture & Data Strategy

### Architettura Aggiornata e Flusso Dati

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│                          CLIENT WEB (React + Tailwind)                         │
│                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────────┐  │
│  │ Top Bar: Brand "QuotaPPG"  │   Oggi · Domani · Ieri · Valore · Preferiti │  │
│  └──────────────────────────────────────────────────────────────────────────┘  │
│  ┌─────────────────────────┐  ┌─────────────────────────────────────────────┐  │
│  │ Filtro Campionati (☑)   │  │ Barra Ricerca & Controlli Analitici         │  │
│  │ ─────────────────────── │  │ [🔍 Cerca squadra o lega...] [PPG: Gen│C/T] │  │
│  │ [Cerca lega...]         │  │ [☑ Solo Cambio Spread AH] [Δ PPG] [Quote]   │  │
│  │ [Top Leghe] [Svuota]    │  ├─────────────────────────────────────────────┤  │
│  │ ☑ Italia · Serie A      │  │ Griglia Partite, PPG, 1X2 & Asian Handicap  │  │
│  │ ☑ Inghilterra · Premier │  │ Ora │ Match │ PPG 5G │ 1 X 2 │ AH Ap │ AH Ch│  │
│  │ ☐ Albania · Superiore   │  │ ────┼───────┼────────┼───────┼───────┼──────│  │
│  │ (Salvati in automatico) │  │ ... │ A - B │ 2.2/1.0│ 1.80..│ -0.25 │-0.50*│  │
│  └─────────────────────────┘  └──────────────────────┬──────────────────────┘  │
│                                                      ▼                         │
│                               ┌─────────────────────────────────────────────┐  │
│                               │ Cassetto Dettaglio (Ultime 5 + Quadro AH)   │  │
│                               └─────────────────────────────────────────────┘  │
└──────────────────────────────────────────┬─────────────────────────────────────┘
                                           │ GET /api/matches & POST /hydrate
                                           ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│                        SERVER PROXY & MOTORE QUOTE ASIAN                       │
│                                                                                │
│  ┌────────────────────────────┐   ┌─────────────────────────────────────────┐  │
│  │ Normalizzatore Asian Odds  │◀──│ • Connettore AsianOdds (ScoreTrend)     │  │
│  │ • Linea Apertura + 1 / 2   │   │ • Estrattore ASIAN_HANDICAP (Event GQL) │  │
│  │ • Linea Chiusura + 1 / 2   │   │   Selezione main-line eq. apertura/att. │  │
│  │ • Calcolo Δ Spread & Inv.  │   │ • Parser PPG Ultime 5 & Quote 1X2       │  │
│  └────────────────────────────┘   └─────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────┘
```

### Estensione del Modello Dati (`AsianHandicapOdds`)
- **`openLine`**: Valore numerico dello spread Asian di apertura riferito alla squadra di casa (es. `-0.5`, `-0.25`, `0`, `+0.25`, `+0.75`).
- **`openHome` / `openAway`**: Quote decimali Casa e Ospite associate alla linea di apertura.
- **`closeLine`**: Valore numerico dello spread Asian attuale / di chiusura riferito alla squadra di casa.
- **`closeHome` / `closeAway`**: Quote decimali Casa e Ospite associate alla linea attuale / di chiusura.
- **`lineDelta`**: Differenza `closeLine - openLine` (es. `-0.25` indica indurimento dell'handicap a favore della squadra di casa; `+0.25` indica movimento verso l'ospite).
- **`lineShifted` & `invertedFavorite`**: Indicatori booleani per evidenziare immediatamente i cambi di spread e le inversioni di favorita tra apertura e chiusura, con indicazione della fonte (`bookmaker` / `provider`).

### Mappatura Interazioni e Stato
- **Gestione Spunte Campionati (`selectedLeagueKeys`)**: Set persistente di chiavi `nazione::campionato` salvato in `localStorage`. Include una modalità di visualizzazione nel pannello laterale per vedere *Tutti i campionati disponibili oggi* (così da aggiungere o togliere spunte facilmente) oppure *Solo i campionati attivi*, mostrando un messaggio chiaro con pulsante rapido `Seleziona campionati` qualora l'utente deselezioni tutte le spunte.
- **Filtro e Ordinamento Cambio Spread (`onlyLineShift`, ordinamento `ahShift`)**: Permette di filtrare con un clic i soli incontri in cui `openLine !== closeLine` e di ordinare la tabella per ampiezza della variazione di spread Asian (`|lineDelta|`).
