"""
Measures how often the checks would be wrong on a labelled sample, and suggests cut-offs. It trains nothing.

    python calibrate.py signature samples/          python calibrate.py face samples/ --references 1

Folder layout, one folder per person (forged/ is optional and only used for signatures):
    samples/<person>/genuine/*.png      samples/<person>/forged/*.png

The first --references genuine files of each person stand in for the approved references; the others are the probes.
A probe's score is its best similarity to any of them, exactly as the app does it. It is compared with
  - the same person's references      (should match)
  - every other person's references   (should not match)
  - the same person's, for forged/   (copied signatures: should not match)

Cut-offs: a score at or above "match" is a Match, below "no match" is a No match, and Unclear in between.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from engines import FaceEngine, SignatureEngine
from main import read_pages

PICTURES = {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp"}


def pictures(folder: Path, limit: int) -> list[Path]:
    return sorted(p for p in folder.glob("*") if p.suffix.lower() in PICTURES)[:limit] if folder.is_dir() else []


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("kind", choices=["face", "signature"])
    ap.add_argument("folder", type=Path)
    ap.add_argument("--references", type=int, default=3, help="reference files per person (default 3, the app allows 5)")
    ap.add_argument("--probes", type=int, default=6, help="genuine and forged probes per person (default 6)")
    ap.add_argument("--max-false-match", type=float, default=0.01, help="target share of wrong matches (default 0.01)")
    ap.add_argument("--max-false-reject", type=float, default=0.01, help="target share of wrong no-matches (default 0.01)")
    ap.add_argument("--find", action="store_true", help="signatures: run the finder first (whole pages). Default: files are already cropped")
    ap.add_argument("--json", action="store_true", help="print the numbers as JSON")
    args = ap.parse_args()
    engine = FaceEngine() if args.kind == "face" else SignatureEngine()
    unusable = 0

    def embed(path: Path):
        nonlocal unusable
        page = read_pages(path.read_bytes(), path.name)[0][0]
        if args.kind == "signature" and not args.find:
            found = [engine.describe(page)]
        else:
            found = engine.find(page)
        # Several faces: take the biggest here. In the app a person picks one.
        best = max(found, key=lambda f: f.box[2] * f.box[3], default=None)
        if best is None or best.embedding is None:
            unusable += 1
            return None
        return best.embedding

    people = {}
    for d in sorted(p for p in args.folder.iterdir() if p.is_dir()):
        genuine = pictures(d / "genuine", args.references + args.probes)
        if len(genuine) <= args.references:
            continue
        vectors = [embed(p) for p in genuine]
        people[d.name] = ([v for v in vectors[:args.references] if v is not None], [v for v in vectors[args.references:] if v is not None],
                          [v for p in pictures(d / "forged", args.probes) if (v := embed(p)) is not None])
    people = {k: v for k, v in people.items() if v[0]}
    if len(people) < 2:
        raise SystemExit("Need at least 2 people with more genuine files than --references.")

    def best(probe, refs):
        return max(engine.similarity(probe, r) for r in refs)

    same = np.array([best(p, refs) for refs, probes, _ in people.values() for p in probes])
    other = np.array([best(p, refs) for a, (_, probes, _) in people.items() for p in probes for b, (refs, _, _) in people.items() if a != b])
    forged = np.array([best(p, refs) for refs, _, fakes in people.values() for p in fakes])
    # "match" limits wrong matches on the hardest negatives available; "no match" limits wrong rejections.
    hardest = forged if len(forged) else other
    match = float(np.quantile(hardest, 1 - args.max_false_match))
    no_match = min(match, float(np.quantile(same, args.max_false_reject)))

    def summary(m, n):
        r = {"match_at": round(m, 3), "no_match_below": round(n, 3)}
        for label, s in (("same person", same), ("another person", other), ("copied signature", forged)):
            if len(s):
                r[label] = {"checks": len(s), "Match": round(float((s >= m).mean()), 4), "Unclear": round(float(((s < m) & (s >= n)).mean()), 4), "No match": round(float((s < n).mean()), 4)}
        return r

    grid = np.linspace(float(min(same.min(), other.min())), 1, 400)
    eer = {label: round(float(min((max((same < t).mean(), (s >= t).mean()) for t in grid))), 4) for label, s in (("another person", other), ("copied signature", forged)) if len(s)}
    result = {"kind": args.kind, "people": len(people), "references": args.references, "unusable_files": unusable, "equal_error_rate": eer, "suggested": summary(match, no_match)}
    if args.json:
        print(json.dumps(result))
        return
    print(f"{args.kind}: {len(people)} people, {args.references} reference(s) each, {unusable} unusable file(s)")
    print(f"Equal error rate (one single cut-off): {eer}")
    print(f"\nSuggested cut-offs: match at {match:.3f} or more, no match below {no_match:.3f}")
    for label, row in result["suggested"].items():
        if isinstance(row, dict):
            print(f"  {label:17} {row['checks']:6} checks:  Match {row['Match']:7.2%}   Unclear {row['Unclear']:7.2%}   No match {row['No match']:7.2%}")
    print("\n  cut-off   wrongly rejected   other person accepted" + ("   copy accepted" if len(forged) else ""))
    for t in np.arange(0.2, 1.0, 0.05):
        print(f"  {t:7.2f}   {(same < t).mean():16.2%}   {(other >= t).mean():21.2%}" + (f"   {(forged >= t).mean():13.2%}" if len(forged) else ""))


if __name__ == "__main__":
    main()
