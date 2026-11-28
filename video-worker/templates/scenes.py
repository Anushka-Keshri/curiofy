"""Fixed, parameterized Manim scenes — never executes model-written code."""

import json
import math
import os
from manim import (
    BLUE,
    DOWN,
    GREEN,
    GREY,
    LEFT,
    ORANGE,
    RED,
    RIGHT,
    UP,
    WHITE,
    YELLOW,
    Axes,
    Circle,
    Create,
    Dot,
    FadeIn,
    Line,
    Rectangle,
    Scene,
    Text,
    VGroup,
    ValueTracker,
    Write,
    always_redraw,
    linear,
)
from templates.params import (
    CircuitTemplateParams,
    EquationTemplateParams,
    PendulumTemplateParams,
    PopulationTemplateParams,
)


def _load_params() -> dict:
    raw = os.environ.get("CURIOFY_SCENE_PARAMS", "{}")
    return json.loads(raw)


class CircuitBasicScene(Scene):
    """Renders series, parallel, or fault DC circuit recaps using validated solver numbers."""

    def construct(self) -> None:
        p = CircuitTemplateParams.model_validate(_load_params())
        title = Text(p.title, font_size=34, color=WHITE).to_edge(UP)
        caption = Text(p.caption, font_size=22, color=YELLOW).to_edge(DOWN)

        loop = Rectangle(width=6.0, height=3.0, color=GREY)
        battery = VGroup(
            Rectangle(width=0.9, height=1.2, color=BLUE, fill_opacity=0.25),
            Text(f"{p.battery_voltage:g}V", font_size=22, color=WHITE),
        ).move_to(LEFT * 3.0)

        bulbs = VGroup()
        bulb_color = RED if p.mode == "fault" else YELLOW
        positions = (
            [RIGHT * 3.0]
            if p.bulb_count == 1
            else (
                [UP * 1.5 + LEFT * 0.6, UP * 1.5 + RIGHT * 1.2]
                if p.mode != "parallel"
                else [RIGHT * 0.8, RIGHT * 3.0]
            )
        )
        for idx, pos in enumerate(positions[: p.bulb_count], start=1):
            glow = Circle(radius=0.45, color=bulb_color, fill_opacity=0.35).move_to(pos)
            lbl = Text(f"L{idx}\n{p.bulb_voltage:g}V", font_size=18, color=WHITE).move_to(pos)
            bulbs.add(VGroup(glow, lbl))

        self.play(Write(title), Create(loop), FadeIn(battery), FadeIn(bulbs))

        if p.mode == "fault" and p.fault_code:
            alert = Text(f"FAULT: {p.fault_code}", font_size=30, color=RED).move_to(DOWN * 0.2)
            self.play(FadeIn(alert), loop.animate.set_color(RED))
        else:
            dot = Dot(color=BLUE).move_to(loop.get_top())
            self.play(dot.animate.move_to(loop.get_right()), run_time=1.0, rate_func=linear)
            self.play(dot.animate.move_to(loop.get_bottom()), run_time=1.0, rate_func=linear)

        stats = Text(f"I = {p.current_a:g} A", font_size=22, color=GREEN).next_to(loop, DOWN, buff=0.2)
        self.play(FadeIn(stats), Write(caption))
        self.wait(1.0)


class PendulumMotionScene(Scene):
    """Animates damped/undamped pendulum motion with period readout."""

    def construct(self) -> None:
        p = PendulumTemplateParams.model_validate(_load_params())
        title = Text(p.title, font_size=34, color=WHITE).to_edge(UP)
        caption = Text(p.caption, font_size=22, color=YELLOW).to_edge(DOWN)

        pivot = UP * 1.8
        rod_len = min(3.2, max(1.4, 1.8 * math.sqrt(p.length_m)))
        omega0 = math.sqrt(p.gravity / p.length_m)
        theta0 = math.radians(p.initial_angle_deg)
        t_tracker = ValueTracker(0.0)

        def bob_pos():
            t = t_tracker.get_value()
            th = theta0 * math.exp(-0.5 * p.damping * t) * math.cos(omega0 * t)
            return pivot + RIGHT * (rod_len * math.sin(th)) + DOWN * (rod_len * math.cos(th))

        rod = always_redraw(lambda: Line(pivot, bob_pos(), color=WHITE))
        bob = always_redraw(lambda: Circle(radius=0.24, color=BLUE, fill_opacity=0.85).move_to(bob_pos()))
        info = Text(f"L={p.length_m:g}m  g={p.gravity:g}  T≈{p.period_s:.2f}s", font_size=22, color=GREEN).next_to(title, DOWN)

        self.play(Write(title), FadeIn(info), FadeIn(rod), FadeIn(bob))
        self.play(t_tracker.animate.set_value(min(5.0, p.period_s * 2)), run_time=3.5, rate_func=linear)
        self.play(Write(caption))
        self.wait(0.8)


class EquationSweepScene(Scene):
    """Plots a validated formula curve on labeled axes."""

    def construct(self) -> None:
        p = EquationTemplateParams.model_validate(_load_params())
        title = Text(p.title, font_size=32, color=WHITE).to_edge(UP)
        formula = Text(p.formula_label, font_size=24, color=BLUE).next_to(title, DOWN)
        caption = Text(p.caption, font_size=20, color=YELLOW).to_edge(DOWN)

        x_span = max(1e-3, p.x_max - p.x_min)
        y_span = max(1e-3, p.y_max - p.y_min)
        axes = Axes(
            x_range=[p.x_min, p.x_max, x_span / 4],
            y_range=[p.y_min, p.y_max, y_span / 4],
            x_length=7.0,
            y_length=3.6,
            tips=False,
        ).shift(DOWN * 0.2)

        coords = [axes.c2p(pt[0], pt[1]) for pt in p.points]
        segments = VGroup(*[Line(coords[i], coords[i + 1], color=GREEN, stroke_width=4) for i in range(len(coords) - 1)])

        self.play(Write(title), Write(formula), Create(axes))
        self.play(Create(segments), run_time=2.5)
        self.play(Write(caption))
        self.wait(0.8)


class PopulationCurveScene(Scene):
    """Plots predator-prey Lotka-Volterra curves for ecosystem moments."""

    def construct(self) -> None:
        p = PopulationTemplateParams.model_validate(_load_params())
        title = Text(p.title, font_size=32, color=WHITE).to_edge(UP)
        caption = Text(p.caption, font_size=20, color=YELLOW).to_edge(DOWN)

        r, f, dt = 30.0, 10.0, 0.05
        prey_pts, pred_pts = [], []
        for step in range(120):
            t = step * dt
            prey_pts.append((t, r))
            pred_pts.append((t, f))
            dr = (p.alpha * r - p.beta * r * f) * dt
            df = (0.5 * p.beta * r * f - p.gamma * f) * dt
            r = max(0.5, min(120.0, r + dr))
            f = max(0.5, min(120.0, f + df))

        y_max = max(40.0, max(v for _, v in prey_pts + pred_pts))
        axes = Axes(x_range=[0, 6, 1], y_range=[0, y_max, y_max / 4], x_length=7.0, y_length=3.6, tips=False)
        prey_lines = VGroup(*[Line(axes.c2p(*prey_pts[i]), axes.c2p(*prey_pts[i + 1]), color=GREEN) for i in range(len(prey_pts) - 1)])
        pred_lines = VGroup(*[Line(axes.c2p(*pred_pts[i]), axes.c2p(*pred_pts[i + 1]), color=ORANGE) for i in range(len(pred_pts) - 1)])

        self.play(Write(title), Create(axes))
        self.play(Create(prey_lines), Create(pred_lines), run_time=2.5)
        self.play(Write(caption))
        self.wait(0.8)

