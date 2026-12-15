from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import IsolationForest

from fraud.features import FEATURES

MODEL_PATH = Path(__file__).resolve().parent / "model.joblib"
MODEL_VERSION = "isoforest-2026-12-v1"
SEED = 42
N_CLAIMS = 2000
ANOMALY_SHARE = 0.05


def _normal_claims(rng: np.random.Generator, n: int) -> np.ndarray:
    return np.column_stack(
        [
            np.clip(rng.lognormal(np.log(0.08), 0.8, n), 0.002, 1.0),
            np.clip(rng.gamma(2.0, 250.0, n), 0, 3650).round(),
            np.clip(rng.exponential(3.0, n), 0, 90).round(),
            rng.poisson(0.25, n).astype(float),
            np.clip(rng.normal(1.0, 0.25, n), 0.1, 3.0),
            rng.binomial(2, 0.03, n).astype(float),
            np.clip(rng.normal(14, 3.5, n), 0, 23).round(),
        ]
    )


def _make_anomalous(rng: np.random.Generator, row: np.ndarray) -> np.ndarray:
    row = row.copy()
    tweaks = [
        lambda r: r.__setitem__(0, rng.uniform(0.6, 1.0)),
        lambda r: r.__setitem__(1, float(rng.integers(0, 20))),
        lambda r: r.__setitem__(2, float(rng.integers(25, 120))),
        lambda r: r.__setitem__(3, float(rng.poisson(2) + 1)),
        lambda r: r.__setitem__(4, rng.uniform(0.15, 0.5)),
        lambda r: r.__setitem__(5, float(rng.binomial(3, 0.6) + 1)),
        lambda r: r.__setitem__(6, float(rng.choice([0, 1, 2, 3, 4, 23]))),
    ]
    for index in rng.choice(len(tweaks), size=int(rng.integers(2, 5)), replace=False):
        tweaks[index](row)
    return row


def generate_dataset(n: int = N_CLAIMS, seed: int = SEED) -> np.ndarray:
    rng = np.random.default_rng(seed)
    data = _normal_claims(rng, n)
    for index in rng.choice(n, size=int(n * ANOMALY_SHARE), replace=False):
        data[index] = _make_anomalous(rng, data[index])
    return data


def train(seed: int = SEED) -> Dict[str, Any]:
    data = generate_dataset(seed=seed)
    model = IsolationForest(n_estimators=200, contamination=0.05, random_state=42).fit(data)
    raw = -model.score_samples(data)
    q05, q25, q50, q75, q95 = np.percentile(data, [5, 25, 50, 75, 95], axis=0)
    iqr = q75 - q25
    spread = np.where(iqr > 0, iqr, np.where(q95 - q05 > 0, q95 - q05, 1.0))
    return {
        "model": model,
        "version": MODEL_VERSION,
        "sklearn": sklearn.__version__,
        "features": list(FEATURES),
        "raw_min": float(raw.min()),
        "raw_max": float(raw.max()),
        "medians": dict(zip(FEATURES, q50.tolist(), strict=True)),
        "spreads": dict(zip(FEATURES, spread.tolist(), strict=True)),
    }


def save(bundle: Dict[str, Any], path: Path = MODEL_PATH) -> Path:
    joblib.dump(bundle, path)
    return path


if __name__ == "__main__":
    print(f"saved {save(train())}")
