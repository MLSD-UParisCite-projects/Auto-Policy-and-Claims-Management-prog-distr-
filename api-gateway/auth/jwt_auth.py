from datetime import datetime, timedelta, timezone
from typing import Callable

import jwt
from fastapi import Depends, Request

from auth.users import Role, UserInfo
from core.errors import ProblemError
from core.settings import Settings, get_settings

COOKIE_NAME = "access_token"
JWT_ALGORITHM = "HS256"


def create_access_token(user: UserInfo, settings: Settings) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user.sub,
        "name": user.name,
        "role": user.role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_ttl_min)).timestamp()),
    }
    if user.client_id is not None:
        payload["clientId"] = user.client_id
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str, settings: Settings) -> UserInfo:
    try:
        claims = jwt.decode(token, settings.jwt_secret, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise ProblemError(401, "token-expired", "Votre session a expiré. Veuillez vous reconnecter.") from exc
    except jwt.InvalidTokenError as exc:
        raise ProblemError(401, "invalid-token", "Jeton d'authentification invalide.") from exc

    return UserInfo(
        sub=claims["sub"],
        name=claims["name"],
        role=claims["role"],
        client_id=claims.get("clientId"),
    )


async def current_user(request: Request) -> UserInfo:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise ProblemError(401, "unauthorized", "Authentification requise.")
    return decode_access_token(token, get_settings())


def require_roles(*roles: Role) -> Callable:
    allowed = set(roles)

    async def _dependency(user: UserInfo = Depends(current_user)) -> UserInfo:
        if user.role not in allowed:
            raise ProblemError(
                403,
                "forbidden",
                f"Accès refusé pour le rôle '{user.role}'.",
            )
        return user

    return _dependency
