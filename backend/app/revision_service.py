"""Revision Lab generator: 3 validated practice questions + student-language recap + spoken audio."""

import json
from typing import Any

from app.config import Settings
from app.gemini_client import (
    GeminiTransport,
    GoogleGenAITransport,
    generate_validated_json,
)
from app.models import MomentRecord, PracticeQuestion, RevisionLabData

REVISION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["recap", "questions"],
    "additionalProperties": False,
    "properties": {
        "recap": {"type": "string", "minLength": 20},
        "questions": {
            "type": "array",
            "minItems": 3,
            "maxItems": 3,
            "items": {
                "type": "object",
                "required": ["question", "options", "answer", "explanation"],
                "additionalProperties": False,
                "properties": {
                    "question": {"type": "string", "minLength": 5},
                    "options": {
                        "type": "array",
                        "minItems": 4,
                        "maxItems": 4,
                        "items": {"type": "string", "minLength": 1},
                    },
                    "answer": {"type": "string", "minLength": 1},
                    "explanation": {"type": "string", "minLength": 5},
                },
            },
        },
    },
}


def _mock_revision_content(
    moment: MomentRecord, language: str, teacher_context: str
) -> dict[str, Any]:
    domain = moment.envelope.domain
    title = moment.envelope.title
    note_line = (
        f" Teacher context: {teacher_context.strip()}"
        if teacher_context.strip()
        else ""
    )

    if domain == "circuit":
        recap = (
            f"[MOCK {language}] In '{title}', electrical current flows only through closed "
            f"conducting paths from the battery's positive terminal back to negative. "
            f"Series loads split the source voltage while parallel branches share full source voltage."
            f"{note_line}"
        )
        questions = [
            {
                "question": "If you add a second identical bulb in series with the first bulb, what happens to the voltage across each bulb?",
                "options": [
                    "Each bulb gets half the battery voltage",
                    "Each bulb gets double the battery voltage",
                    "Each bulb keeps the full battery voltage",
                    "Both bulbs immediately short-circuit",
                ],
                "answer": "Each bulb gets half the battery voltage",
                "explanation": "Two identical resistances in series form a symmetric voltage divider, splitting V_bat equally.",
            },
            {
                "question": "Why does an open switch stop a bulb from glowing?",
                "options": [
                    "It creates an OPEN_CIRCUIT so current drops to 0 A",
                    "It reverses the battery polarity",
                    "It doubles the bulb's resistance",
                    "It causes an OVERVOLTAGE burnout",
                ],
                "answer": "It creates an OPEN_CIRCUIT so current drops to 0 A",
                "explanation": "An open switch breaks the conducting loop, preventing current from flowing through the bulb.",
            },
            {
                "question": "What happens if a 9V battery is connected directly to a bulb rated for 6V?",
                "options": [
                    "OVERVOLTAGE causes the bulb to burn out",
                    "The bulb glows softly at 50% brightness",
                    "Current becomes zero automatically",
                    "The battery voltage drops to 3V",
                ],
                "answer": "OVERVOLTAGE causes the bulb to burn out",
                "explanation": "Exceeding the bulb's rated_voltage damages the filament and triggers an OVERVOLTAGE fault.",
            },
        ]
    elif domain == "pendulum":
        recap = (
            f"[MOCK {language}] In '{title}', the pendulum swings under gravity with restoring "
            f"acceleration -(g/L)sin(θ). Longer strings swing more slowly (T ≈ 2π√(L/g)), and "
            f"without damping total mechanical energy K + U stays conserved.{note_line}"
        )
        questions = [
            {
                "question": "How does doubling a simple pendulum's length L affect its small-angle period?",
                "options": [
                    "Period increases by a factor of √2",
                    "Period doubles exactly",
                    "Period is cut in half",
                    "Period does not depend on length",
                ],
                "answer": "Period increases by a factor of √2",
                "explanation": "Since T = 2π√(L/g), replacing L with 2L multiplies T by √2 ≈ 1.414.",
            },
            {
                "question": "When damping is 0 and no driving force is applied, what happens to total energy K + U?",
                "options": [
                    "It stays conserved while K and U trade back and forth",
                    "It decays exponentially to zero",
                    "It grows unboundedly every swing",
                    "It equals zero at the lowest point",
                ],
                "answer": "It stays conserved while K and U trade back and forth",
                "explanation": "Without friction or air resistance, potential energy at the peaks converts losslessly to kinetic energy at the bottom.",
            },
            {
                "question": "Why do we integrate -(g/L)sin(θ) with RK4 instead of the small-angle approximation?",
                "options": [
                    "Large release angles have a longer true period than 2π√(L/g)",
                    "Small-angle formulas require a battery",
                    "RK4 eliminates gravity from the equation",
                    "sin(θ) is always larger than θ",
                ],
                "answer": "Large release angles have a longer true period than 2π√(L/g)",
                "explanation": "Because sin(θ) < θ for large angles, the restoring force is weaker and the true nonlinear period is longer.",
            },
        ]
    else:
        recap = (
            f"[MOCK {language}] Recap of '{title}': {moment.envelope.summary} "
            f"Explore how changing key parameters shifts the system's curve or equilibrium.{note_line}"
        )
        questions = [
            {
                "question": f"What is the primary topic explored in '{title}'?",
                "options": [
                    moment.envelope.summary[:80],
                    "Quantum chromodynamics lattice gauge theory",
                    "Deep-sea hydrothermal plate tectonics",
                    "Medieval architectural arches",
                ],
                "answer": moment.envelope.summary[:80],
                "explanation": "This Revision Lab moment is directly tied to the captured simulation envelope.",
            },
            {
                "question": "Why does Curiofy separate deterministic solvers from AI explanations?",
                "options": [
                    "So physics numbers and failure codes are computed accurately without guessing",
                    "So the app cannot work offline",
                    "To remove all interactive sliders",
                    "To avoid showing any warnings",
                ],
                "answer": "So physics numbers and failure codes are computed accurately without guessing",
                "explanation": "Deterministic solvers compute exact results and issue codes; Gemini only explains them.",
            },
            {
                "question": "When should you verify highlighted 'uncertain' parts after snapping a board diagram?",
                "options": [
                    "Before trusting the final numerical values in the simulation",
                    "Never — uncertain values are always ignored",
                    "Only after deleting the moment",
                    "Only when using a different browser",
                ],
                "answer": "Before trusting the final numerical values in the simulation",
                "explanation": "Correcting illegible labels ensures the deterministic solver simulates the exact setup from class.",
            },
        ]

    return {"recap": recap, "questions": questions}


def generate_revision_content(
    moment: MomentRecord,
    language: str,
    teacher_context: str,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> tuple[str, list[PracticeQuestion]]:
    """Generate a spoken-friendly recap and 3 validated practice questions for a moment."""
    if settings.mock_gemini and transport is None:
        raw = _mock_revision_content(moment, language, teacher_context)
    else:
        client = transport or GoogleGenAITransport(settings.gemini_api_key)
        prompt = (
            f"Create a Revision Lab study pack for this snapped class moment in language '{language}'.\n\n"
            f"Moment Envelope:\n{json.dumps(moment.envelope.model_dump(), indent=2)}\n\n"
            f"Solver-grounded explanation from class:\n{moment.explanation or '(none)'}\n\n"
            f"Aligned teacher transcript / teacher note:\n{teacher_context or '(unavailable)'}\n\n"
            "Requirements:\n"
            "1. 'recap': a clear 3-5 sentence spoken-style recap suitable for Text-to-Speech.\n"
            "2. 'questions': EXACTLY 3 multiple-choice practice questions, each with 4 options, "
            "the exact matching 'answer' string (must equal one of the 4 options), and a short 'explanation'.\n"
            "3. Base every technical fact on the provided envelope, explanation, and teacher note."
        )
        raw = generate_validated_json(
            transport=client,
            model=settings.gemini_model_runtime,
            contents=[prompt],
            json_schema=REVISION_SCHEMA,
            system_instruction=(
                "You create concise, accurate science revision recaps and 3 multiple-choice "
                "practice questions grounded in the class moment. Output strict JSON."
            ),
            temperature=0.3,
        )

    questions = [PracticeQuestion.model_validate(q) for q in raw["questions"]]
    return str(raw["recap"]), questions

