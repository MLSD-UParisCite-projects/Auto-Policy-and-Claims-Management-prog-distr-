# protos

gRPC contracts used between the microservices.

| File | Server | Client | Port |
|---|---|---|---|
| `policy/v1/policy.proto` | policy-service | claim-service | `50051` (K8s port name `grpc-policy`) |

## RPCs

| RPC | Purpose |
|---|---|
| `GetPolicy(GetPolicyRequest) → GetPolicyResponse` | Read one policy. |
| `CheckCoverage(CheckCoverageRequest) → CheckCoverageResponse` | Decide whether a claim is covered and how much can be paid. |

`CheckCoverageResponse`:

- `covered`: `true` only if the policy is `ACTIVE` and `incident_date` is between `start_date` and `end_date`.
- `reasons`: why it is not covered (empty when covered).
- `payable_amount = min(max(0, claimed_amount - deductible), coverage_limit)`. A `coverage_limit` of `0` means no cap. Always `0` when not covered.

Dates are ISO-8601 strings (`YYYY-MM-DD`); an empty `incident_date` means today. Amounts are in euros.

## Errors

| gRPC status | When |
|---|---|
| `NOT_FOUND` | Unknown `policy_id`. |
| `INVALID_ARGUMENT` | Empty `policy_id`, invalid `incident_date`, negative `claimed_amount`. |
| `UNAVAILABLE` / `DEADLINE_EXCEEDED` | policy-service down or too slow. Clients answer `503`. |

Clients must always set a deadline of **2 seconds** (`timeout=2.0`).

## Generate Python code

```bash
pip install grpcio-tools==1.86.0
python -m grpc_tools.protoc -I protos \
  --python_out=gen --grpc_python_out=gen --pyi_out=gen \
  protos/policy/v1/policy.proto
```

Run it from the repo root. Then import with `from policy.v1 import policy_pb2, policy_pb2_grpc`, with `gen/` on the Python path.
Generated code is not committed: each service generates it at build time.

## Check the contract

```bash
docker run --rm -v "$PWD:/w" -w /w/protos bufbuild/buf:1.76.0 lint
docker run --rm -v "$PWD:/w" -w /w/protos bufbuild/buf:1.76.0 format --diff --exit-code
docker run --rm -v "$PWD:/w" -w /w/protos bufbuild/buf:1.76.0 breaking --against "/w/.git#branch=main,subdir=protos"
```

CI (`.github/workflows/protos.yml`) runs lint, format and breaking-change checks on every pull request that touches `protos/`.

## Changing the contract

- Never change the type or number of an existing field, and never reuse a deleted field number. Add new fields with new numbers.
- A breaking change needs a new package (`policy.v2`).
- Contract changes need a review from both developers.
