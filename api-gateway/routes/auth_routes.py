from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from auth.jwt_auth import COOKIE_NAME, create_access_token, current_user
from auth.rate_limit import check_login_rate_limit
from auth.users import CamelModel, UserInfo, authenticate_user
from core.errors import ProblemError, problem_responses
from core.settings import get_settings

router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64, examples=["jean"])
    password: str = Field(..., min_length=1, max_length=128, examples=["jean123"])


class AuthUserResponse(CamelModel):
    user: UserInfo


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


@router.post(
    "/login",
    response_model=AuthUserResponse,
    responses=problem_responses(401, 422, 429),
    summary="Connexion utilisateur (pose un cookie JWT httpOnly)",
)
async def login(payload: LoginRequest, request: Request, response: Response) -> AuthUserResponse:
    settings = get_settings()
    redis = getattr(request.app.state, "redis", None)
    await check_login_rate_limit(
        redis,
        client_ip=_client_ip(request),
        limit=settings.login_rate_limit,
        window_sec=settings.login_rate_window_sec,
    )

    user = authenticate_user(payload.username, payload.password)
    if user is None:
        raise ProblemError(401, "invalid-credentials", "Identifiant ou mot de passe incorrect.")

    token = create_access_token(user, settings)
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=settings.jwt_ttl_min * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    return AuthUserResponse(user=user)


@router.post(
    "/logout",
    status_code=204,
    responses=problem_responses(401),
    summary="Déconnexion utilisateur (supprime le cookie JWT)",
)
async def logout(response: Response, _user: UserInfo = Depends(current_user)) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=COOKIE_NAME,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.get(
    "/me",
    response_model=AuthUserResponse,
    responses=problem_responses(401),
    summary="Récupérer le profil de l'utilisateur connecté",
)
async def me(user: UserInfo = Depends(current_user)) -> AuthUserResponse:
    return AuthUserResponse(user=user)
