import os
from threading import RLock
from uuid import UUID

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv()

app = Flask(__name__)
registration_lock = RLock()


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "*"
    return response

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
if not supabase_url or not supabase_key:
    raise RuntimeError("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set")

supabase: Client = create_client(supabase_url, supabase_key)


def error(message, status):
    return jsonify({"error": message}), status


def valid_uuid(value):
    try:
        return str(UUID(str(value)))
    except (ValueError, TypeError, AttributeError):
        return None


@app.get("/")
def index():
    return jsonify({"service": "CampusConnect API", "status": "ok"})


@app.get("/api/events")
def list_events():
    try:
        result = supabase.table("events").select("*").execute()
        return jsonify(result.data)
    except APIError as exc:
        return error(exc.message, 500)


@app.post("/api/events")
def create_event():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error("request body must be a JSON object", 400)
    # Pass through the schema's event fields; Supabase validates actual columns.
    allowed = {"title", "capacity", "organizer_id", "status"}
    values = {key: value for key, value in body.items() if key in allowed}
    if not values.get("title") or not values.get("capacity"):
        return error("title and capacity are required", 400)
    try:
        result = supabase.table("events").insert(values).select("*").execute()
        return (jsonify(result.data[0]), 201) if result.data else error("event could not be created", 500)
    except APIError as exc:
        return error(exc.message, 400)


@app.patch("/api/events/<event_id>")
def update_event(event_id):
    event_id = valid_uuid(event_id)
    if not event_id:
        return error("event id must be a valid UUID", 400)
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error("request body must be a JSON object", 400)
    allowed = {"title", "capacity", "organizer_id", "status"}
    values = {key: value for key, value in body.items() if key in allowed}
    try:
        with registration_lock:
            if "capacity" in values and values["capacity"] is not None:
                registrations = (supabase.table("registrations").select("id", count="exact")
                                 .eq("event_id", event_id).execute())
                count = getattr(registrations, "count", None)
                if count is None:
                    count = len(registrations.data)
                if int(values["capacity"]) < count:
                    return error("capacity cannot be lower than the current registration count", 409)
            result = supabase.table("events").update(values).eq("id", event_id).select("*").execute()
        return (jsonify(result.data[0]), 200) if result.data else error("event not found", 404)
    except APIError as exc:
        return error(exc.message, 400)


@app.delete("/api/events/<event_id>")
def delete_event(event_id):
    event_id = valid_uuid(event_id)
    if not event_id:
        return error("event id must be a valid UUID", 400)
    try:
        with registration_lock:
            result = supabase.table("events").delete().eq("id", event_id).select("id").execute()
        return (jsonify({"deleted": True}), 200) if result.data else error("event not found", 404)
    except APIError as exc:
        return error(exc.message, 409)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    event_id = valid_uuid(event_id)
    if not event_id:
        return error("event id must be a valid UUID", 400)
    try:
        result = supabase.table("events").select("*").eq("id", event_id).maybe_single().execute()
        if not result.data:
            return error("event not found", 404)
        return jsonify(result.data)
    except APIError as exc:
        return error(exc.message, 500)


@app.post("/api/registrations")
def create_registration():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error("request body must be a JSON object", 400)
    user_id = valid_uuid(body.get("user_id"))
    event_id = valid_uuid(body.get("event_id"))
    if not user_id or not event_id:
        return error("user_id and event_id must be valid UUIDs", 400)

    try:
        # Render's service runs a single Gunicorn worker by default. The lock keeps
        # the count-and-insert section serialized for simultaneous requests here.
        with registration_lock:
            return _insert_registration(user_id, event_id)
    except APIError as exc:
        if getattr(exc, "code", None) == "23505":
            return error("user is already registered for this event", 409)
        return error(exc.message, 500)


def _insert_registration(user_id, event_id):
    try:
        event_result = supabase.table("events").select("*").eq("id", event_id).maybe_single().execute()
        event = event_result.data
        if not event:
            return error("event not found", 404)
        if str(event.get("status", "open")).lower() in {"closed", "cancelled", "canceled"} or event.get("is_open") is False:
            return error("registration is closed for this event", 409)

        existing = (
            supabase.table("registrations")
            .select("id")
            .eq("user_id", user_id)
            .eq("event_id", event_id)
            .execute()
        )
        if existing.data:
            return error("user is already registered for this event", 409)

        registrations = (
            supabase.table("registrations")
            .select("id", count="exact")
            .eq("event_id", event_id)
            .execute()
        )
        capacity = event.get("capacity")
        registration_count = getattr(registrations, "count", None)
        if registration_count is None:
            registration_count = len(registrations.data)
        if capacity is not None and registration_count >= int(capacity):
            return error("event is full", 409)

        result = (
            supabase.table("registrations")
            .insert({"user_id": user_id, "event_id": event_id})
            .select("*")
            .execute()
        )
        if not result.data:
            return error("registration could not be created", 500)
        return jsonify(result.data[0]), 201
    except APIError as exc:
        # A database uniqueness constraint may catch two simultaneous requests.
        if getattr(exc, "code", None) == "23505":
            return error("user is already registered for this event", 409)
        return error(exc.message, 500)


@app.delete("/api/registrations")
def delete_registration():
    body = request.get_json(silent=True) or {}
    user_id = valid_uuid(body.get("user_id"))
    event_id = valid_uuid(body.get("event_id"))
    if not user_id or not event_id:
        return error("user_id and event_id must be valid UUIDs", 400)
    try:
        result = (supabase.table("registrations").delete().eq("user_id", user_id)
                  .eq("event_id", event_id).select("id").execute())
        return (jsonify({"deleted": True}), 200) if result.data else error("registration not found", 404)
    except APIError as exc:
        return error(exc.message, 500)


@app.get("/api/me/registrations")
def my_registrations():
    # With authentication disabled, the caller supplies the user UUID.
    user_id = valid_uuid(request.args.get("user_id"))
    if not user_id:
        return error("user_id query parameter must be a valid UUID", 400)
    try:
        result = (
            supabase.table("registrations")
            .select("*,events(*)")
            .eq("user_id", user_id)
            .execute()
        )
        return jsonify(result.data)
    except APIError as exc:
        return error(exc.message, 500)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id):
    event_id = valid_uuid(event_id)
    if not event_id:
        return error("event id must be a valid UUID", 400)
    try:
        event_result = supabase.table("events").select("id").eq("id", event_id).maybe_single().execute()
        if not event_result.data:
            return error("event not found", 404)
        result = (
            supabase.table("registrations")
            .select("*,users(id,email,role)")
            .eq("event_id", event_id)
            .execute()
        )
        return jsonify(result.data)
    except APIError as exc:
        return error(exc.message, 500)


if __name__ == "__main__":
    app.run(debug=True)
