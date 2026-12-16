"""Validate requests before building the native parameter graph."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from .networks import parse_network
from .study import Network, Point

Positive = Annotated[float, Field(ge=1e-12, le=1e12, allow_inf_nan=False)]
Name = Annotated[str, Field(min_length=1, max_length=144)]


class Locate(Network):
    values: Point


class Constraint(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    left: Name
    op: Literal["=", "<=", ">=", "<", ">"]
    factor: Positive
    right: Name | None = None


class Draw(Network):
    ids: list[Annotated[int, Field(ge=0, lt=2**53)]] = Field(min_length=1, max_length=2000)
    mode: Literal["screen", "random", "representative", "pair", "ranges", "volume"]
    constraints: list[Constraint] = Field(default_factory=list, max_length=64)
    lower: Positive = 0.01
    upper: Positive = 100.0
    margin: float = Field(default=0, ge=0, le=5, allow_inf_nan=False)
    count: int = Field(default=1, ge=1, le=100)
    seed: int = Field(default=0, ge=0, lt=2**32)


def evaluate(operation, data, *, public):
    from .ParameterGeometry import locate_parameter, parameter_names

    pg, _ = parse_network(data["spec"], public=public)
    if operation == "locate":
        return {"id": locate_parameter(pg, data["values"])}
    names = parameter_names(pg)
    net = pg.network()
    direct = any(len(term) > 1 for i in range(pg.dimension()) for term in net.logic(i))
    if operation == "names":
        return {"names": names, "method": "direct" if direct else "log"}
    from .ConstrainedSampling import sample_parameters

    if operation != "draw":
        raise ValueError("Unknown sampling operation.")
    options = Draw.model_validate(data).model_dump(exclude={"spec"})
    n = len(options["ids"])
    work = sum(2 ** len(net.inputs(i)) for i in range(pg.dimension()))
    if len(names) > 128 or work > 512 or n * work > 120_000:
        raise ValueError("The sampling problem is too large. Reduce the selection or simplify the network.")
    if direct and (n > 64 or options["count"] > 24):
        raise ValueError("Numerical search supports up to 64 parameter IDs and 24 samples per request.")
    if public and (n > 128 or options["count"] > 32 or len(names) > 64 or (direct and n > 8)):
        raise ValueError("This sample exceeds the public service budget. Reduce the selection or run locally.")
    if options["mode"] == "ranges":
        from .ParameterRanges import parameter_ranges

        if n != 1 or direct:
            raise ValueError("Ranges require one node with pure product logic.")
        options["mode"] = "representative"
        out = sample_parameters(pg, **options)
        if out["compatible"]:
            out["ranges"] = parameter_ranges(pg, options["ids"][0], **{
                key: options[key] for key in ("constraints", "lower", "upper", "margin")
            })
        return out
    return sample_parameters(pg, **options)
