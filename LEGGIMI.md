# Palestra di scacchi

La tua versione personale di chess.com, tutta in locale.

**Avvio:** doppio clic su `Avvia Scacchi.command` → si apre il browser su http://127.0.0.1:5180. Per chiuderla chiudi la finestra del Terminale.

## Cosa c'è

- **Gioca** — computer adattivo: parte dal tuo livello e lo aggiorna dopo ogni partita; legge il tuo profilo e ti porta su aperture, tattiche e finali dove vai peggio. Livello fisso da 300 a 2800, orologio, apertura da allenare. L'**allenatore** ti ferma quando sbagli, spiega perché e ti fa riprovare; suggerimenti a due livelli e «cosa minaccia?».
- **Revisione** — ogni mossa classificata (brillante, grande, migliore, … svarione) con spiegazione in italiano, precisione stile chess.com, grafico della valutazione, momenti chiave, «riprova la mossa», varianti libere con Stockfish.
- **Puzzle** — 270.000 puzzle Lichess divisi per livello e tema, valutazione Elo, modalità sui tuoi punti deboli, Rush di 3 minuti.
- **I miei errori** — ogni errore grave delle tue partite diventa un esercizio con ripasso dilazionato (1, 3, 7, 16… giorni).
- **Partite** — import da chess.com e lichess (solo dati pubblici) o da PGN; analisi automatica in coda.
- **Il mio stile** — precisione per fase, tipi di errore, aperture, abitudini, temi dei puzzle, punti forti e deboli con l'allenamento consigliato.

## Da sapere

- I dati stanno nel browser (IndexedDB) dell'indirizzo 127.0.0.1:5180: usa sempre il lanciatore e fai ogni tanto **Impostazioni → Esporta backup**.
- L'analisi delle partite gira solo mentre la pagina è aperta (circa 10–25 secondi a partita a profondità 14).
- Motore: Stockfish 19 «lite» nel browser (multi-thread). Puzzle: database Lichess, licenza CC0.

## Per rigenerare i puzzle

```
node strumenti/prepara_puzzle.mjs /percorso/lichess_db_puzzle.csv.zst
```
(il file si scarica da https://database.lichess.org/#puzzles)
