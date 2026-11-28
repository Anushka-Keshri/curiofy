"""Strict parameter schemas for Curiofy's fixed, parameterized Manim templates."""

from typing import Any, Literal
from pydantic import BaseModel, Field


class CircuitTemplateParams(BaseModel):
    mode: Literal["series", "parallel", "fault"] = "series"
    title: str = Field(min_length=1, max_length=80)
    battery_voltage: float = Field(ge=-1000, le=1000)
    bulb_count: int = Field(ge=1, le=4, default=1)
    bulb_voltage: float = Field(ge=0, le=1000, default=9.0)
    current_a: float = Field(ge=0, le=100000, default=0.9)
    fault_code: str = Field(default="", max_length=40)
    caption: str = Field(min_length=1, max_length=180)


class PendulumTemplateParams(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    length_m: float = Field(gt=0, le=50, default=1.0)
    gravity: float = Field(gt=0, le=100, default=9.81)
    damping: float = Field(ge=0, le=5, default=0.0)
    initial_angle_deg: float = Field(ge=-170, le=170, default=20.0)
    period_s: float = Field(gt=0, le=60, default=2.01)
    caption: str = Field(min_length=1, max_length=180)


class EquationTemplateParams(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    formula_label: str = Field(min_length=1, max_length=80)
    x_label: str = Field(default="x", max_length=24)
    y_label: str = Field(default="y", max_length=24)
    x_min: float = 0.0
    x_max: float = 12.0
    y_min: float = 0.0
    y_max: float = 2.0
    points: list[list[float]] = Field(min_length=2, max_length=120)
    caption: str = Field(min_length=1, max_length=180)


class PopulationTemplateParams(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    prey_label: str = Field(default="Rabbits", max_length=24)
    predator_label: str = Field(default="Foxes", max_length=24)
    alpha: float = Field(gt=0, le=5, default=0.8)
    beta: float = Field(gt=0, le=2, default=0.04)
    gamma: float = Field(gt=0, le=5, default=0.5)
    caption: str = Field(min_length=1, max_length=180)


TEMPLATE_REGISTRY: dict[str, tuple[type[BaseModel], str]] = {
    "circuit_basic": (CircuitTemplateParams, "CircuitBasicScene"),
    "pendulum_motion": (PendulumTemplateParams, "PendulumMotionScene"),
    "equation_sweep": (EquationTemplateParams, "EquationSweepScene"),
    "population_curve": (PopulationTemplateParams, "PopulationCurveScene"),
}


def validate_template_params(template: str, params: dict[str, Any]) -> BaseModel:
    """Validate template name against fixed allowlist and parse strict params."""
    if template not in TEMPLATE_REGISTRY:
        allowed = ", ".join(sorted(TEMPLATE_REGISTRY))
        raise ValueError(f"Unsupported video template '{template}'. Allowed: {allowed}")
    model_cls, _ = TEMPLATE_REGISTRY[template]
    return model_cls.model_validate(params)


def template_json_schema(template: str) -> dict[str, Any]:
    if template not in TEMPLATE_REGISTRY:
        raise ValueError(f"Unsupported video template '{template}'.")
    model_cls, _ = TEMPLATE_REGISTRY[template]
    return model_cls.model_json_schema()

