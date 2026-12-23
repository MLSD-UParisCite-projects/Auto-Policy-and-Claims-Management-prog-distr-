import json
from dataclasses import dataclass
from functools import lru_cache
from typing import Dict, Literal, Optional

import bcrypt
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from core.settings import get_settings

Role = Literal["customer", "adjuster", "admin"]


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class UserInfo(CamelModel):
    sub: str
    name: str
    role: Role
    client_id: Optional[str] = None


@dataclass(frozen=True)
class StoredUser:
    username: str
    name: str
    role: Role
    password_hash: str
    client_id: Optional[str] = None

    def to_user_info(self) -> UserInfo:
        return UserInfo(sub=self.username, name=self.name, role=self.role, client_id=self.client_id)


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=10)).decode("utf-8")


def _default_demo_users() -> Dict[str, StoredUser]:
    users = [
        StoredUser(
            username="jean",
            name="Jean Dupont",
            role="customer",
            client_id="CLI-001",
            password_hash=_hash_password("jean123"),
        ),
        StoredUser(
            username="claire",
            name="Claire Moreau",
            role="adjuster",
            client_id=None,
            password_hash=_hash_password("claire123"),
        ),
        StoredUser(
            username="admin",
            name="Administrateur",
            role="admin",
            client_id=None,
            password_hash=_hash_password("admin123"),
        ),
    ]
    return {u.username: u for u in users}


@lru_cache
def _load_users_cached(users_json: Optional[str]) -> Dict[str, StoredUser]:
    if not users_json:
        return _default_demo_users()

    raw_list = json.loads(users_json)
    store: Dict[str, StoredUser] = {}
    for entry in raw_list:
        username = str(entry["username"]).strip()
        pw_hash = entry.get("passwordHash") or entry.get("password_hash")
        if not pw_hash:
            pw_hash = _hash_password(str(entry["password"]))
        store[username] = StoredUser(
            username=username,
            name=str(entry.get("name", username)),
            role=entry["role"],
            client_id=entry.get("clientId") or entry.get("client_id"),
            password_hash=pw_hash,
        )
    return store


def get_user_store() -> Dict[str, StoredUser]:
    return _load_users_cached(get_settings().users_json)


def authenticate_user(username: str, password: str) -> Optional[UserInfo]:
    stored = get_user_store().get(username.strip())
    if stored is None:
        return None
    try:
        valid = bcrypt.checkpw(password.encode("utf-8"), stored.password_hash.encode("utf-8"))
    except ValueError:
        return None
    return stored.to_user_info() if valid else None
