"""Loads plugin JSON schemas from shared/schemas/ as a single source of truth."""

from functools import lru_cache
import json
from typing import Any
from jsonschema import validate

from app.config import SHARED_DIR

SCHEMAS_DIR = SHARED_DIR / "schemas"


@lru_cache
def load_plugin_schemas() -> dict[str, dict[str, Any]]:
    schemas: dict[str, dict[str, Any]] = {}
    if not SCHEMAS_DIR.exists():
        return schemas
    for path in sorted(SCHEMAS_DIR.glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        schemas[doc["domain"]] = doc
    return schemas


def validate_spec(domain: str, spec: dict[str, Any]) -> None:
    """Validate a domain spec against its registered JSON schema (no-op for generic)."""
    plugin = load_plugin_schemas().get(domain)
    if plugin is None:
        return
    validate(instance=spec, schema=plugin["specSchema"])


def validate_patch_ops(domain: str, ops: list[dict[str, Any]]) -> None:
    """Validate patch ops against the plugin's allowedPatchOps JSON schema."""
    plugin = load_plugin_schemas().get(domain)
    if plugin is None:
        return
    validate(instance=ops, schema=plugin["allowedPatchOps"])

