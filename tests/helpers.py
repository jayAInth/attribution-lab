from attribution_lab import Dataset, parse_csv

HEADER = (
    "contact_id,timestamp,event,channel,deal_id,amount,currency,utm_source,utm_medium,utm_campaign"
)


def load(*rows: str, **options) -> Dataset:
    """Short rows are padded with empty cells."""
    width = HEADER.count(",")
    lines = [r + "," * (width - r.count(",")) for r in rows]
    return parse_csv("\n".join([HEADER, *lines]) + "\n", **options)
