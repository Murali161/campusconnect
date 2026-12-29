import os
from uuid import UUID

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv()

app = Flask(__name__)


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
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
        event_result = supabase.table("events").select("id,capacity").eq("id", event_id).maybe_single().execute()
        event = event_result.data
        if not event:
            return error("event not found", 404)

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
            .select("id")
            .eq("event_id", event_id)
            .execute()
        )
        capacity = event.get("capacity")
        if capacity is not None and len(registrations.data) >= capacity:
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
