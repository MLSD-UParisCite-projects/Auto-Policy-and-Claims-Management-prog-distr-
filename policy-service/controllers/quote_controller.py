from datetime import date

from fastapi import APIRouter

from core.errors import problem_responses
from domain.pricing import QuoteInput, compute_quote
from schemas.quote_schema import QuoteFactor, QuoteRequest, QuoteResponse

router = APIRouter(prefix="/quotes", tags=["Quotes"])


@router.post(
    "",
    response_model=QuoteResponse,
    summary="Calculer une prime d'assurance (devis)",
    responses=problem_responses(400),
)
async def create_quote(payload: QuoteRequest):
    quote = compute_quote(
        QuoteInput(
            coverage_type=payload.coverage_type,
            vehicle_value=payload.vehicle_value,
            vehicle_age=max(0, date.today().year - payload.vehicle_year),
            driver_age=payload.driver_age,
            bonus_malus=payload.bonus_malus,
        )
    )
    return QuoteResponse(
        base=quote.base,
        premium=quote.premium,
        breakdown=[QuoteFactor(code=f.code, label=f.label, value=f.value, impact=f.impact) for f in quote.factors],
    )
