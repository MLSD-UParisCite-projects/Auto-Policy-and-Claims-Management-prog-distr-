import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

import joblib
import numpy as np
import sklearn

from fraud.features import FEATURES, ClaimContext, ai_is_usable, build_features
from fraud.train import MODEL_PATH, save, train
from schemas import DamageAssessment, FraudAssessment, FraudLevel, TopFeature

logger = logging.getLogger("assessment-service")

EARLY_CLAIM_DAYS = 15
HIGH_CLAIM_RATIO = 0.8
LATE_DECLARATION_DAYS = 30
AI_OVERCLAIM_FACTOR = 2.0
ML_WEIGHT = 0.6
RULES_WEIGHT = 0.4
FLAG_WEIGHT = 0.25
MEDIUM_THRESHOLD = 0.3
HIGH_THRESHOLD = 0.7


def _euros(value: float) -> str:
    return f"{value:,.0f} €".replace(",", " ")


def red_flags(context: ClaimContext, assessment: DamageAssessment, ai_usable: bool) -> List[str]:
    reasons = []
    days = (context.incident_date - context.policy_start).days
    if days < 0:
        reasons.append("Sinistre antérieur à la date de début du contrat.")
    elif days < EARLY_CLAIM_DAYS:
        reasons.append(f"Sinistre survenu {days} jour(s) après la souscription (moins de {EARLY_CLAIM_DAYS} jours).")
    if context.coverage_limit > 0 and context.claimed_amount > HIGH_CLAIM_RATIO * context.coverage_limit:
        share = context.claimed_amount / context.coverage_limit
        reasons.append(f"Montant réclamé égal à {share * 100:.0f} % du plafond de garantie (plus de 80 %).")
    delay = (context.declared_at.date() - context.incident_date).days
    if delay > LATE_DECLARATION_DAYS:
        reasons.append(f"Sinistre déclaré {delay} jours après les faits (plus de {LATE_DECLARATION_DAYS} jours).")
    if not assessment.is_vehicle_photo:
        reasons.append("Les photos ne montrent pas de véhicule.")
    if ai_usable and (assessment.inconsistencies or not assessment.consistent_with_description):
        detail = f" : {assessment.inconsistencies[0]}" if assessment.inconsistencies else "."
        reasons.append(f"Les photos ne correspondent pas à la description{detail}")
    if ai_usable and context.claimed_amount > AI_OVERCLAIM_FACTOR * assessment.estimated_cost_max_eur:
        reasons.append(
            f"Montant réclamé ({_euros(context.claimed_amount)}) supérieur au double de l'estimation maximale "
            f"des photos ({_euros(assessment.estimated_cost_max_eur)})."
        )
    return reasons


def level_for(score: float) -> FraudLevel:
    if score >= HIGH_THRESHOLD:
        return FraudLevel.HIGH
    if score >= MEDIUM_THRESHOLD:
        return FraudLevel.MEDIUM
    return FraudLevel.LOW


class FraudScorer:
    def __init__(self, bundle: Dict[str, Any]) -> None:
        if list(bundle["features"]) != list(FEATURES):
            raise ValueError("fraud model was trained on different features")
        self.bundle = bundle
        self.model = bundle["model"]
        self.version: str = bundle["version"]

    def ml_score(self, features: Dict[str, float]) -> float:
        row = np.array([[features[name] for name in FEATURES]])
        raw = float(-self.model.score_samples(row)[0])
        low, high = self.bundle["raw_min"], self.bundle["raw_max"]
        return float(np.clip((raw - low) / (high - low), 0.0, 1.0))

    def top_features(self, features: Dict[str, float], count: int = 3) -> List[TopFeature]:
        medians, spreads = self.bundle["medians"], self.bundle["spreads"]
        deviations = {name: abs(features[name] - medians[name]) / spreads[name] for name in FEATURES}
        ranked = sorted((name for name in FEATURES if deviations[name] > 0), key=lambda n: (-deviations[n], n))
        return [
            TopFeature(
                name=name,
                value=features[name],
                typical=round(medians[name], 4),
                deviation=round(deviations[name], 2),
            )
            for name in ranked[:count]
        ]

    def score(
        self,
        context: ClaimContext,
        assessment: DamageAssessment,
        fallback_reason: Optional[str] = None,
        extra_reasons: Sequence[str] = (),
    ) -> FraudAssessment:
        usable = ai_is_usable(assessment, fallback_reason)
        features = build_features(context, assessment, usable)
        ml = self.ml_score(features)
        reasons = red_flags(context, assessment, usable) + list(extra_reasons)
        score = round(ML_WEIGHT * ml + RULES_WEIGHT * min(1.0, len(reasons) * FLAG_WEIGHT), 3)
        return FraudAssessment(
            score=score,
            level=level_for(score),
            ml_score=round(ml, 3),
            reasons=reasons,
            top_features=self.top_features(features),
            model_version=self.version,
        )


def load_scorer(path: Path = MODEL_PATH) -> FraudScorer:
    if path.exists():
        bundle = joblib.load(path)
        if bundle.get("sklearn") == sklearn.__version__:
            return FraudScorer(bundle)
        logger.warning("fraud model built with another scikit-learn version, retraining")
    else:
        logger.warning("fraud model not found, training it", extra={"path": str(path)})
    bundle = train()
    try:
        save(bundle, path)
    except OSError:
        logger.warning("fraud model could not be saved", extra={"path": str(path)})
    return FraudScorer(bundle)
