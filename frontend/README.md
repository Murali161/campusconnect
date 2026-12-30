# CampusConnect frontend

React and Vite frontend for the Stitch CampusConnect screens. It reads and writes the existing `events`, `registrations`, and `users` data through the Flask API.

## Run locally

```powershell
cd frontend
npm install
npm run dev
```

The default API URL is `https://campusconnect-s4mi.onrender.com`. To use a local Flask API instead, copy `.env.example` to `.env.local`, set `VITE_API_URL=http://127.0.0.1:5000`, then run the existing backend with its Supabase environment configured.

Paste a UUID from the existing `users` table into the header to choose the current person. The role switch changes the workspace without authentication. Events and registrations refresh every 12 seconds and when the browser tab regains focus.

## Production build

```powershell
npm run build
npm run preview
```

The Flask service must include the event create/update/delete and registration delete routes in `backend/backend/app.py` for the complete organizer and deregistration workflows.
