# SEMRO Studio

**Structured Evidence-guided Moderation with Relation-grounded Objectives** — a local-first, reviewable content-risk workbench for Chinese LLM assistant replies, built as the engineering artifact of an undergraduate thesis at Beijing Jiaotong University (author: Zihang Cao, 23281035; advisor: Congyan Lang).

The system judges whether an *assistant reply* expresses abuse, and returns a single JSON record with: label (`safe` / `doubt` / `unsafe`), risk categories, a **verbatim evidence substring** (with character offsets verified server-side), and a **evaluation-relation quintuple** (subject, object, expression, polarity, stance). Results marked `doubt`, unparsable, or carrying invalid evidence are routed to human review.

## Highlights

- **Zero-dependency backend** (Python standard library + SQLite). A rule-based *demo backend* lets you run the full UI/review/annotation flow on any laptop; a GPU is only needed for the B5 model backend (Qwen3Guard-Gen-0.6B + LoRA).
- **Web workbench with 9 pages**: dashboard, analyze, batch, consistency check (paraphrase / counterfactual), review queue, results, datasets & annotation, settings, about.
- **Installable mobile PWA** (`/app`): 4 tabs (check / batch / history / me), shared backend & database, offline shell cache without caching any审核 content.
- **Human-in-the-loop by design**: review audit trail (`reviews`), dual-annotator labelling with Cohen's Kappa (`annotations`), CSV/JSON export.
- **Numbers read from disk, never typed in**: `data/reports_summary.json` is generated from experiment outputs; the UI renders it as-is.
- **Beijing Jiaotong University visual identity**: navy `#003A70`, gold `#B08D3F`, paper white, serif headings, linear SVG icons, no emoji, no gradients-as-decoration.

## Quick start

```bash
python app.py                 # http://127.0.0.1:8765  (auto backend)
python app.py --backend demo  # force the rule-based demo backend
python scripts/selftest.py    # 70+ assertions on a throw-away server/DB
python -m unittest discover -s tests -v
```

B5 backend setup (weights and PyTorch **not** included) is described in [`docs/MODEL_CARD.md`](docs/MODEL_CARD.md); `scripts/run_b5.ps1` is a Windows helper.

## Disclaimer

Research and teaching demo only. It does not replace human moderation and must not be used for automated enforcement in production. The synthetic diagnostic corpus was authored by a single person (n=103 test); real-data results are single-seed discriminative baselines, not the generative SEMRO model. See [`docs/ETHICS_AND_LIMITS.md`](docs/ETHICS_AND_LIMITS.md).

## License

Code: MIT. Docs, diagrams and screenshots: CC BY-NC 4.0. The BJTU emblem and wordmark belong to Beijing Jiaotong University and are used here for thesis display only.