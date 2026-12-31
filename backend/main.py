"""FastAPI backend for SwiftShip Logistics Operations Control Tower."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from swiftship.config import PIPELINE_VERSION
from swiftship.db import (
    get_connection,
    has_blob_storage,
    pull_db_from_blob,
    push_db_to_blob,
)
from swiftship.grounding import verify_text_grounding
from swiftship.ingest import replay_quarantine_record
from swiftship.pipeline import (
    apply_exception_action,
    bootstrap_if_empty,
    get_dashboard_payload,
    get_exception_detail,
    get_order_detail,
    list_orders_summary,
    rerun_seed,
    reset_to_seed,
    simulate_dirty_feed,
)
from swiftship.reconcile import reconcile_all

app = FastAPI(
    title="SwiftShip Logistics FDE Control Tower API",
    version="1.0.0",
    description="Deterministic 3-system freight reconciliation, quarantine replay, and revenue recovery API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def disable_api_cache(request: Request, call_next: Any) -> Any:
    """Ensure API endpoints are never cached by CDN edges or browser HTTP caches."""
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response


class ExceptionActionRequest(BaseModel):
    action: str = Field(..., description="Approve Dispute | Mark Resolved | Escalate | Reopen")
    actor: str = Field(default="VP Operations")
    note: str = Field(default="")


class QuarantineReplayRequest(BaseModel):
    payload: dict[str, Any]
    actor: str = Field(default="Ops Engineer")


class GroundingVerifyRequest(BaseModel):
    text: str


async def _ensure_state_loaded() -> None:
    """Ensure local SQLite is hydrated from Vercel Blob (when configured) or seed data."""
    if has_blob_storage():
        pulled = await pull_db_from_blob()
        if pulled:
            conn = get_connection()
            try:
                ver_row = conn.execute("SELECT value FROM app_meta WHERE key = 'pipeline_version'").fetchone()
                if ver_row and ver_row["value"] == PIPELINE_VERSION:
                    return
            except Exception:
                pass
            finally:
                conn.close()
            # Older Blob snapshot from prior deploy -> refresh cleanly to audited seed baseline once
            reset_to_seed()
            await push_db_to_blob()
            return
    result = bootstrap_if_empty()
    if result.get("seeded") and has_blob_storage():
        await push_db_to_blob()


async def _persist_if_blob() -> None:
    if has_blob_storage():
        await push_db_to_blob()


@app.get("/api/health")
async def health() -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        orders_cnt = conn.execute("SELECT COUNT(*) AS c FROM orders").fetchone()["c"]
        exc_cnt = conn.execute("SELECT COUNT(*) AS c FROM exceptions").fetchone()["c"]
        return {
            "status": "ok",
            "orders": int(orders_cnt),
            "exceptions": int(exc_cnt),
            "blob_enabled": has_blob_storage(),
        }
    finally:
        conn.close()


@app.get("/api/dashboard")
async def get_dashboard(
    carrier: Optional[str] = Query(default=None),
    tier: Optional[str] = Query(default=None),
    exception_type: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        return get_dashboard_payload(
            conn,
            carrier=carrier,
            tier=tier,
            exception_type=exception_type,
            search=search,
        )
    finally:
        conn.close()


@app.get("/api/exceptions/{exception_id}")
async def exception_detail(exception_id: str) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        detail = get_exception_detail(conn, exception_id)
        if not detail:
            raise HTTPException(status_code=404, detail=f"Exception '{exception_id}' not found")
        return detail
    finally:
        conn.close()


@app.get("/api/orders")
async def list_orders(
    carrier: Optional[str] = Query(default=None),
    tier: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        items = list_orders_summary(conn, carrier=carrier, tier=tier, search=search)
        return {"orders": items, "count": len(items)}
    finally:
        conn.close()


@app.get("/api/orders/{order_id}")
async def order_detail(order_id: str) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        detail = get_order_detail(conn, order_id)
        if not detail:
            raise HTTPException(status_code=404, detail=f"Order '{order_id}' not found")
        return detail
    finally:
        conn.close()


@app.post("/api/exceptions/{exception_id}/action")
async def exception_action(exception_id: str, body: ExceptionActionRequest) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        res = apply_exception_action(conn, exception_id, body.action, actor=body.actor, note=body.note)
        if not res.get("ok"):
            raise HTTPException(status_code=400, detail=res.get("error", "Action failed"))
    finally:
        conn.close()
    if not res.get("unchanged"):
        await _persist_if_blob()
    return res


@app.post("/api/quarantine/{quarantine_id}/replay")
async def quarantine_replay(quarantine_id: str, body: QuarantineReplayRequest) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        res = replay_quarantine_record(conn, quarantine_id, body.payload, actor=body.actor)
        if not res.get("ok"):
            # Persist even failed edit update so updated reason survives
            conn.close()
            await _persist_if_blob()
            raise HTTPException(status_code=422, detail=res.get("error", "Validation failed"))
        summary = reconcile_all(conn)
        res["summary"] = summary
    finally:
        try:
            conn.close()
        except Exception:
            pass
    await _persist_if_blob()
    return res


@app.post("/api/simulate-dirty-feed")
async def run_simulate_dirty_feed() -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        res = simulate_dirty_feed(conn)
    finally:
        conn.close()
    await _persist_if_blob()
    return res


@app.post("/api/reset")
async def run_reset() -> dict[str, Any]:
    res = reset_to_seed()
    await _persist_if_blob()
    return {"ok": True, **res}


@app.post("/api/rerun-seed")
async def run_seed_idempotency() -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        res = rerun_seed(conn)
    finally:
        conn.close()
    await _persist_if_blob()
    return res


@app.post("/api/grounding/verify")
async def verify_grounding(body: GroundingVerifyRequest) -> dict[str, Any]:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        return verify_text_grounding(body.text, conn)
    finally:
        conn.close()


@app.get("/api/export/exceptions.csv")
async def export_exceptions_csv() -> StreamingResponse:
    await _ensure_state_loaded()
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT e.exception_id, e.exception_type, e.order_id, e.carrier_code,
                   e.customer_tier, e.impact_usd, e.severity, e.resolution_status, e.summary
            FROM exceptions e
            ORDER BY e.impact_usd DESC
            """
        ).fetchall()
    finally:
        conn.close()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["exception_id", "exception_type", "order_id", "carrier_code", "customer_tier", "impact_usd", "severity", "resolution_status", "summary"]
    )
    for r in rows:
        writer.writerow([r[k] for k in r.keys()])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=swiftship_exceptions.csv"},
    )


# Local single-server convenience: serve built Vite frontend if present
_LOCAL_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _LOCAL_DIST.exists():
    app.mount("/", StaticFiles(directory=str(_LOCAL_DIST), html=True), name="frontend")
