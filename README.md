# Markdrop OCR

Web app locale per convertire documenti PDF in Markdown usando GLM-OCR tramite
Ollama. Mostra l'anteprima del PDF nel browser, esegue l'OCR sul documento
intero e restituisce Markdown modificabile con download del file `.md`.

## Funzionalita

- App FastAPI local-first: i PDF caricati restano sulla tua macchina.
- Backend Ollama configurato per `glm-ocr:latest`.
- Anteprima PDF nel browser prima della conversione.
- Modalita Markdown raw/preview con supporto MathJax per le formule.
- Pulizia di base dell'output OCR: tabelle HTML semplici, operatori LaTeX
  comuni e rilevamento del titolo del documento.

## Requisiti

- Python 3.12 consigliato.
- Git, per installare il GLM-OCR SDK da GitHub.
- Ollama in esecuzione localmente sulla porta `11434`.
- Modello `glm-ocr:latest` installato in Ollama.

## Installazione

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
ollama pull glm-ocr:latest
```

## Avvio

Avvia Ollama se non e' gia' attivo:

```bash
./scripts/start_ollama_server.sh
```

Poi avvia la web app:

```bash
./scripts/start_app.sh
```

Apri `http://127.0.0.1:8000`.

Puoi sovrascrivere host o porta:

```bash
APP_HOST=127.0.0.1 APP_PORT=8080 ./scripts/start_app.sh
```

## Configurazione

La configurazione SDK di default e'
[config/glmocr-ollama.yaml](config/glmocr-ollama.yaml):

- host: `localhost`
- porta: `11434`
- path: `/api/generate`
- modello: `glm-ocr:latest`
- modalita API: `ollama_generate`

Puoi usare un'altra configurazione GLM-OCR con:

```bash
GLMOCR_CONFIG=/path/to/config.yaml ./scripts/start_app.sh
```

I job runtime vengono scritti di default nella directory temporanea di sistema.
Puoi cambiare destinazione con:

```bash
GLMOCR_JOBS_DIR=/path/to/jobs ./scripts/start_app.sh
```

## Licenza

MIT
