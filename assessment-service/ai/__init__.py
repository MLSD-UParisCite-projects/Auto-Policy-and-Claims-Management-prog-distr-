from functools import lru_cache

from ai.base import Assessor
from ai.mock_assessor import MockAssessor


@lru_cache
def get_assessor() -> Assessor:
    return MockAssessor()


__all__ = ["Assessor", "MockAssessor", "get_assessor"]
