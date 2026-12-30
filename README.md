# CampusConnect API

A Flask API backed by Supabase. The API exposes events and event registrations.

The React frontend lives in `frontend/`; see [frontend/README.md](frontend/README.md) for local setup.

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/` | Health check |
| `GET` | `/api/events` | Browse events |
| `GET` | `/api/events/<id>` | Get event details |
| `POST` | `/api/events` | Create an event |
| `PATCH` | `/api/events/<id>` | Edit or close/reopen an event |
| `DELETE` | `/api/events/<id>` | Delete an event |
| `POST` | `/api/registrations` | Create a registration |
| `DELETE` | `/api/registrations` | Deregister a user from an event |
| `GET` | `/api/me/registrations?user_id=<uuid>` | List a user's registrations |
| `GET` | `/api/events/<id>/registrations` | List event registrations |

Create a registration with JSON containing `user_id` and `event_id` UUID values.

## Run locally

Use Python 3.12. Install the packages from the backend directory and provide the two Supabase variables from `.env.example` in a local `.env` file:

```powershell
cd backend/backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
python app.py
```

Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env` before starting the API.

## Deploy on Render

The root `render.yaml` defines the Python web service. Push the repository to GitHub, create a Render Blueprint from that repository, and set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` when Render prompts for the unsynced values. Render installs `requirements.txt` from `backend/backend` and starts the app with Gunicorn.

The Supabase project must have the `users`, `events`, and `registrations` tables and relationships used by the API. Its database access policies must permit the operations the API performs with the publishable key.
