#!/usr/bin/env python3
"""
Builds the ticker search directory shipped at public/data/symbols.json.

Run with: npm run symbols   (python3, standard library only)

Raw downloads are cached in .cache/symbols (gitignored); only the compact
directory is committed. Sources and licences are listed in docs/DATA.md
(section DATA_SOURCES). In short:

  * US listings: datasets/nasdaq-listings and datasets/nyse-other-listings
    (NASDAQ Trader symbol directory, ODC-PDDL-1.0).
  * S&P 500 membership: datasets/s-and-p-500-companies (from Wikipedia,
    CC BY-SA 4.0). Because of this the directory file is CC BY-SA 4.0.
  * Members of Nasdaq-100, Dow 30, S&P 600 and the main European and Japanese
    indexes, with their Yahoo symbols: the pytickersymbols package on PyPI
    (MIT, itself compiled from Wikipedia).
  * Market indexes and crypto pairs: a short list kept in this file. Every
    entry is checked against Yahoo Finance's chart endpoint, which supplies
    its name and currency; entries Yahoo does not know are dropped.

The data module inside the pytickersymbols wheel is read with ast.literal_eval,
never imported, so nothing from the download is executed.
"""
from __future__ import annotations

import ast
import csv
import io
import json
import os
import re
import sys
import time
import urllib.request
import zipfile
from datetime import date

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CACHE = os.path.join(ROOT, ".cache", "symbols")
OUT = os.path.join(ROOT, "public", "data", "symbols.json")

JSDELIVR = "https://cdn.jsdelivr.net/gh"
SOURCES = {
    "nasdaq": f"{JSDELIVR}/datasets/nasdaq-listings@main/data/nasdaq-listed-symbols.csv",
    "other": f"{JSDELIVR}/datasets/nyse-other-listings@main/data/other-listed.csv",
    "sp500": f"{JSDELIVR}/datasets/s-and-p-500-companies@main/data/constituents.csv",
    "pyticker": "https://pypi.org/pypi/pytickersymbols/json",
}
UA = {"User-Agent": "Mozilla/5.0 (compatible; riskope-symbols/1.0)"}


def fetch(url: str, name: str, binary: bool = False):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print(f"download {url}")
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
    with open(path, "rb") as f:
        data = f.read()
    return data if binary else data.decode("utf-8-sig")


# ---------------------------------------------------------------- curated lists

# Funds people search for most often. They rank first in search. Editorial choice,
# covering broad index funds, bonds, sectors, factors, commodities and thematic funds.
POPULAR_ETFS = """
SPY VOO IVV VTI QQQ QQQM DIA IWM IWB IWF IWD IJH IJR MDY VB VO VV VUG VTV VBR VBK VOE VOT
MGK SCHD SCHB SCHX SCHG SCHV SCHA SCHF SCHE SCHZ SCHP SCHH VIG VYM DGRO NOBL HDV SDY DVY SPYD JEPI JEPQ
VXUS VEA VWO IEFA IEMG EFA EEM VEU VT ACWI IXUS SPDW SPEM EWJ EWZ EWG EWU EWC EWA FXI MCHI INDA EWT EWY KWEB
BND AGG BNDX BIV BSV BLV VGIT VGSH VGLT TLT IEF SHY IEI SGOV BIL SHV TIP VTIP SCHO LQD VCIT VCSH HYG JNK
MUB TFI EMB BKLN USHY FLOT GOVT MBB
GLD IAU GLDM SLV PPLT DBC PDBC GSG USO UNG DBA CPER
VNQ SCHH XLRE IYR VNQI REET
XLK XLF XLE XLV XLP XLU XLY XLI XLB XLC XLRE VGT VHT VFH VDE VIS VCR VDC VPU VAW VOX
SMH SOXX IGV SKYY HACK CIBR ARKK ARKG ARKW ICLN TAN LIT URA JETS XBI IBB KRE KBE ITB XHB XRT XME GDX GDXJ
USMV SPLV MTUM QUAL VLUE SIZE RSP QUS VFMF AVUV AVDV DFAC DFUS DFAX
TQQQ SQQQ SPXL UPRO SSO SH SDS QLD PSQ SOXL SOXS TNA
IBIT FBTC GBTC ARKB BITO ETHA ETHE
AOR AOM AOA AOK
""".split()

# Market indexes (price levels, no dividends). Kept short: the main ones per market.
INDEXES = """
^GSPC ^DJI ^IXIC ^NDX ^RUT ^NYA ^W5000 ^SP400 ^SP600 ^VIX
^GSPTSE ^BVSP ^MXX ^MERV
^FTSE ^FTMC ^GDAXI ^MDAXI ^FCHI ^STOXX50E ^STOXX ^AEX ^IBEX FTSEMIB.MI ^SSMI ^BFX ^OMX ^OMXC25 ^OMXH25 ^OSEAX ^ATX ^ISEQ PSI20.LS XU100.IS
^N225 ^TOPX ^HSI ^HSCE 000001.SS 399001.SZ 000300.SS ^TWII ^KS11 ^BSESN ^NSEI ^STI ^JKSE ^KLSE ^SET.BK ^AXJO ^AORD ^NZ50
^TA125.TA ^J203.JO ^CASE30
""".split()

# Large crypto assets by market value, as Yahoo pairs against USD, plus a few
# pairs against other currencies. Stablecoins are left out: they hold their peg.
CRYPTO = """
BTC-USD ETH-USD XRP-USD BNB-USD SOL-USD DOGE-USD ADA-USD TRX-USD AVAX-USD LINK-USD TON11419-USD SHIB-USD
DOT-USD BCH-USD LTC-USD XLM-USD NEAR-USD UNI7083-USD ICP-USD APT21794-USD ETC-USD HBAR-USD SUI20947-USD
PEPE24478-USD ATOM-USD FIL-USD ARB11841-USD OP-USD AAVE-USD XMR-USD ALGO-USD VET-USD INJ-USD HYPE32196-USD
BTC-EUR ETH-EUR BTC-GBP ETH-GBP BTC-JPY BTC-CAD BTC-AUD BTC-CHF
""".split()

# pytickersymbols indexes to take, in ranking order, with the label shown in search.
INTL_INDEXES = [
    ("EURO STOXX 50", "Euro Stoxx 50"),
    ("FTSE 100", "FTSE 100"),
    ("DAX", "DAX"),
    ("CAC_40", "CAC 40"),
    ("NIKKEI 225", "Nikkei 225"),
    ("Switzerland 20", "SMI"),
    ("IBEX 35", "IBEX 35"),
    ("AEX", "AEX"),
    ("BEL 20", "BEL 20"),
    ("OMX Stockholm 30", "OMXS30"),
    ("OMX Helsinki 25", "OMXH25"),
    ("MDAX", "MDAX"),
    ("TecDAX", "TecDAX"),
]
US_INDEXES = [("NASDAQ 100", "Nasdaq-100"), ("DOW JONES", "Dow 30"), ("S&P 600", "S&P 600")]

# Yahoo exchange suffix -> trading currency. GBp is pence: prices are 1/100 of a pound.
SUFFIX_CURRENCY = {
    "L": "GBp", "DE": "EUR", "F": "EUR", "PA": "EUR", "AS": "EUR", "BR": "EUR", "MC": "EUR", "MI": "EUR",
    "HE": "EUR", "LS": "EUR", "VI": "EUR", "IR": "EUR", "SW": "CHF", "ST": "SEK", "CO": "DKK", "OL": "NOK",
    "T": "JPY", "HK": "HKD", "TO": "CAD", "AX": "AUD",
}

# ------------------------------------------------------------------- helpers

EXCLUDE_NAME = re.compile(
    r"warrant|\bright(s)?\b|\bunits?\b|preferred|depositary shares,? each representing a? ?1/|notes? due|% notes|"
    r"subordinated|debenture|when[- ]issued|%\s*series|trust preferred|contingent value|\bpfd\b",
    re.I,
)
EXCLUDE_SYMBOL = re.compile(r"[$^#*]|\.(W|WS|U|R|RT)$|\.(WS|U)\.")

MINOR_FUND = re.compile(
    r"buffer|floor|defined|target outcome|\b(january|february|march|april|may|june|july|august|september|october|november|december)\b|"
    r"\b[1-5](\.\d+)?x\b|daily|leveraged|inverse|\bbull\b|\bbear\b|ultra|option income|yieldmax|covered call|premium income|"
    r"weekly pay|\bshort\b|target (\d{4}|date)|\b20[2-4]\d\b|single stock",
    re.I,
)

CLEAN = [
    (re.compile(r"\s+-\s+American Depositary Shares.*$", re.I), " ADR"),
    (re.compile(r"\s+American Depositary Shares.*$", re.I), " ADR"),
    (re.compile(r"\s+-\s+(Class [A-C]) (Common Stock|Ordinary Shares?|Shares).*$", re.I), r" \1"),
    (re.compile(r"\s+(Class [A-C]) (Common Stock|Ordinary Shares?|Shares).*$", re.I), r" \1"),
    (re.compile(r"\s+-\s+(Common Stock|Ordinary Shares?|Common Shares?|Shares of Beneficial Interest).*$", re.I), ""),
    (re.compile(r"\s+(Common Stock|Ordinary Shares?|Common Shares?|Shares of Beneficial Interest).*$", re.I), ""),
    (re.compile(r"\s*\(The\)$"), ""),
]


def clean_name(name: str) -> str:
    n = re.sub(r"\s+", " ", name or "").strip()
    for rx, rep in CLEAN:
        n = rx.sub(rep, n)
    n = n.strip(" ,-")
    return n[:80]


def yahoo_us(sym: str) -> str:
    """NASDAQ Trader writes share classes as BRK.B; Yahoo uses BRK-B."""
    return sym.replace(".", "-").replace(" ", "-")


def yahoo_meta(sym: str):
    """Name and currency from Yahoo's chart endpoint, cached. None if Yahoo has no such symbol."""
    path = os.path.join(CACHE, "yahoo", re.sub(r"[^A-Za-z0-9.\-=^]", "_", sym) + ".json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=5d&interval=1d"
    meta = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
                j = json.loads(r.read())
            m = j["chart"]["result"][0]["meta"]
            meta = {"name": m.get("longName") or m.get("shortName") or sym, "currency": m.get("currency") or "USD", "type": m.get("instrumentType")}
            break
        except urllib.error.HTTPError as e:
            if e.code == 404:
                break
            time.sleep(2 * (attempt + 1))
        except Exception:
            time.sleep(2 * (attempt + 1))
    with open(path, "w") as f:
        json.dump(meta, f)
    time.sleep(0.15)
    return meta


def load_pyticker():
    info = json.loads(fetch(SOURCES["pyticker"], "pytickersymbols.json"))
    wheel = next(u for u in info["urls"] if u["filename"].endswith(".whl"))
    blob = fetch(wheel["url"], wheel["filename"], binary=True)
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        src = z.read("pytickersymbols/indices_data.py").decode("utf-8")
    tree = ast.parse(src)
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", None) == "INDICES":
            return ast.literal_eval(node.value), info["info"]["version"]
    raise SystemExit("pytickersymbols: INDICES not found")


def main() -> None:
    import urllib.parse  # noqa: F401  (used in yahoo_meta)

    rows: dict[str, dict] = {}

    def put(sym, name, kind, group, cur="USD", rank=9):
        sym = sym.strip().upper()
        if not sym or len(sym) > 15 or not re.fullmatch(r"[A-Z0-9^][A-Z0-9.\-=^]*", sym):
            return
        prev = rows.get(sym)
        if prev and prev["rank"] <= rank:
            return
        rows[sym] = {"s": sym, "n": name or (prev or {}).get("n") or sym, "k": kind, "g": group, "c": cur, "rank": rank}

    # US listings (all common stocks and ETFs, rank 4; promoted below if in an index)
    for src in ("nasdaq", "other"):
        text = fetch(SOURCES[src], f"{src}.csv")
        for r in csv.DictReader(io.StringIO(text)):
            sym = r.get("Symbol") or r.get("ACT Symbol") or ""
            if r.get("Test Issue") == "Y" or EXCLUDE_SYMBOL.search(sym):
                continue
            sec = r.get("Security Name") or r.get("Company Name") or ""
            etf = r.get("ETF") == "Y"
            if not etf and EXCLUDE_NAME.search(sec):
                continue
            # Smaller listings (Nasdaq Capital Market, NYSE American and the like) and
            # dated, leveraged or option-income funds stay out unless an index or the
            # popular list names them, which keeps the shipped file small.
            exch = r.get("Market Category") or r.get("Exchange") or ""
            minor = bool(MINOR_FUND.search(sec)) if etf else exch not in ("Q", "G", "N")
            put(yahoo_us(sym), clean_name(sec), "ETF" if etf else "Stock", "", "USD", 5 if minor else 4)

    def promote(sym, group, rank, kind=None):
        r = rows.get(sym)
        if r is None:
            return False
        if r["rank"] > rank:
            r["rank"], r["g"] = rank, group
            if kind:
                r["k"] = kind
        return True

    # S&P 500
    for r in csv.DictReader(io.StringIO(fetch(SOURCES["sp500"], "sp500.csv"))):
        sym = yahoo_us(r["Symbol"])
        if not promote(sym, "S&P 500", 0):
            put(sym, r["Security"], "Stock", "S&P 500", "USD", 0)

    for e in POPULAR_ETFS:
        if not promote(e, "Popular fund", 0, "ETF"):
            print(f"  popular ETF not listed: {e}", file=sys.stderr)

    indices, pyver = load_pyticker()
    for key, label in US_INDEXES:
        for c in indices[key]["companies"]:
            sym = c.get("symbol")
            if sym and "." not in sym:
                if not promote(yahoo_us(sym), label, 1 if label != "S&P 600" else 2):
                    pass
    # International index members, in their home listing and currency.
    intl = 0
    for key, label in INTL_INDEXES:
        for c in indices[key]["companies"]:
            sym = (c.get("symbol") or "").upper()
            m = re.fullmatch(r"[A-Z0-9\-]+\.([A-Z]{1,2})", sym)
            if not m or m.group(1) not in SUFFIX_CURRENCY:
                continue
            if sym not in rows:
                intl += 1
            put(sym, clean_name(c.get("name") or sym), "Stock", label, SUFFIX_CURRENCY[m.group(1)], 3)

    # Indexes and crypto, checked against Yahoo.
    dropped = []
    for sym in INDEXES:
        meta = yahoo_meta(sym)
        if not meta:
            dropped.append(sym)
            continue
        put(sym, meta["name"], "Index", "Index", meta["currency"], 1)
    for sym in CRYPTO:
        meta = yahoo_meta(sym)
        if not meta:
            dropped.append(sym)
            continue
        base = sym.split("-")[0]
        name = re.sub(r"\s+[A-Z]{3}$", "", meta["name"]).strip() or base
        put(sym, f"{name} in {meta['currency']}", "Crypto", "Crypto", meta["currency"], 1 if sym.endswith("-USD") else 2)
    if dropped:
        print(f"  Yahoo does not know, left out: {' '.join(dropped)}", file=sys.stderr)

    listed_minor = sum(1 for r in rows.values() if r["rank"] == 5)
    for sym in [s for s, r in rows.items() if r["rank"] == 5]:
        del rows[sym]
    print(f"  left out {listed_minor} smaller listings and dated or leveraged funds")

    kinds = ["Stock", "ETF", "Index", "Crypto"]
    groups = sorted({r["g"] for r in rows.values() if r["g"]})
    groups = [""] + groups
    currencies = ["USD"] + sorted({r["c"] for r in rows.values()} - {"USD"})
    out_rows = []
    for r in sorted(rows.values(), key=lambda r: (r["rank"], r["s"])):
        row = [r["s"], r["n"], kinds.index(r["k"]), r["rank"], groups.index(r["g"])]
        if r["c"] != "USD":
            row.append(currencies.index(r["c"]))
        out_rows.append(row)

    doc = {
        "v": 1,
        "built": date.today().isoformat(),
        "licence": "CC BY-SA 4.0 (S&P 500 and index membership from Wikipedia via datasets/s-and-p-500-companies and pytickersymbols); US listings ODC-PDDL-1.0 from the NASDAQ Trader symbol directory. See docs/DATA.md.",
        "kinds": kinds,
        "groups": groups,
        "currencies": currencies,
        "rows": out_rows,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(doc, f, separators=(",", ":"), ensure_ascii=False)
    size = os.path.getsize(OUT)
    counts = {k: sum(1 for r in rows.values() if r["k"] == k) for k in kinds}
    print(f"wrote {OUT}: {len(out_rows)} symbols, {size / 1024:.0f} KB; {counts}; {intl} international stocks; pytickersymbols {pyver}")


if __name__ == "__main__":
    import urllib.error  # noqa: F401
    import urllib.parse  # noqa: F401

    main()
