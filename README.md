# Tournament Draw

Run locally with Python 3.11 or newer:

```powershell
python -m pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:8765. Use **Load example** for a synthetic 90-player roster, or **Download template** for the required CSV headers. CSV uses UTF-8. For Excel, save the roster as an .xlsx workbook and place the headers in the first row of the first worksheet.

The app assigns every player once. The starting rules include one player from each tier, department coverage, and minimums for Management, female players, and Generation 8. Each team also needs at least two cute players by default. Set the required `xl` column to `1` for cute or `0` otherwise. Department and tier may be blank. A player with a blank department does not count toward department coverage. The balanced-size setting can be disabled if you want to specify sizes using count rules. Add player pairs to require players to share a team or play on different teams. A player group rule keeps one player apart from every other player who matches both the chosen department and generation.

The solver counts distinct feasible draws automatically and displays the first 50. Equivalent draws that only renumber teams count as one. If it reaches the 15-second search limit before exhausting all draws, it reports the number found as a lower bound. The local app keeps the roster and edited rules in the open page session.

## Run with Docker

```powershell
docker build -t tournament-draw .
docker run --rm -p 127.0.0.1:8765:10000 tournament-draw
```

Open http://127.0.0.1:8765. GET `/healthz` returns HTTP 200.

## Deploy to Render

1. Push the repository to GitHub with `Dockerfile` and `render.yaml` at its root.
2. In Render, select **New → Blueprint** and connect the repository and branch. The Blueprint defines a free Docker web service and its health check. Alternatively, create a **Web Service**, select **Docker**, and set the health check path to `/healthz`.
3. Open the service URL after Render reports a successful deploy. **Load example** and **Generate draws** exercise the solver.

The container listens on `0.0.0.0` using Render's `PORT`. It needs no database or persistent volume. A Render web service is publicly reachable and has no sign-in in this version. Uploaded rosters are processed on the Render server for each request.
