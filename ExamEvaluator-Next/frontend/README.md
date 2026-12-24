# Paperbench UI

The Next.js App Router renders the teacher views in app. The client interaction module handles forms, local view state, keyboard and pointer input, crop overlays, feedback during requests and navigation. The UI reads scoring totals, review flags, eligibility for suggestions and saved evaluations from NestJS. It has no database credentials, OCR code or model files.

Run `npm.cmd run build` in this directory after changing the UI. The Next.js build exports the pages to out. Launch the complete offline app with **../backend/start.bat**. The server hosts both projects at the same origin so teacher cookies and file downloads work without a separate proxy.
