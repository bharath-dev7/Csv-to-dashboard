# CSV → Dashboard

Convert raw CSV data into a visual dashboard automatically, right in the browser. No backend, no build step, no dependencies to install.

## What it does

Upload or drop in a `.csv` file and the app:

- Parses it client-side with PapaParse
- Auto-detects which columns are numeric vs categorical
- Generates a bar chart (average of a numeric field grouped by category), a doughnut chart (category distribution), and a line chart (trend of a numeric field across rows)
- Builds a summary table with min / max / average for every numeric column
- Shows a live terminal-style readout of what it found (row count, column count, detected field types)

All processing happens locally in the browser — the CSV never leaves your device.

## Tech stack

- Vanilla HTML/CSS/JS (single file: `index.html`)
- [PapaParse](https://www.papaparse.com/) for CSV parsing
- [Chart.js](https://www.chartjs.org/) for charts

## Run it

Just open `index.html` in any browser. No server, no install.

Try it instantly with the included `sample-data.csv` (a sales dataset with dates, regions, product categories, revenue, and ratings) — drop it in to see the dashboard populate.

If hosted via GitHub Pages, share the Pages URL and anyone can drop in their own CSV.

## Why this project

Demonstrates: data parsing, automatic type inference, dynamic chart generation, and clean UI/UX design — all in a single dependency-light file. A good structurally-differentiated portfolio piece since it's not just another LLM wrapper.

## Possible extensions

- Support multiple file uploads / comparison view
- Let the user pick which columns map to which chart
- Export the generated dashboard as an image or PDF
- Add filtering / search over rows
