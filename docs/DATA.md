# Data in Riskope

Riskope analyses daily adjusted closes. This page describes where they come from, how the app widens what you can
analyse (ticker search, brokerage imports, other currencies) and how it tells you when the data are incomplete.

## What ships with the app

| File | What it holds | Size |
| :--- | :--- | ---: |
| `public/data/*.json` | Daily adjusted closes for 47 popular funds, stocks and two cryptocurrencies, from 2003 | about 3.5 MB |
| `public/data/fx/*.json` | US dollars per euro, pound, yen, Swiss franc, Canadian and Australian dollar, from 2003 | about 520 KB |
| `public/data/symbols.json` | The ticker search directory: about 9,000 symbols with name, type, list and currency | about 420 KB, 115 KB compressed |

The price and exchange-rate files are refreshed every Friday by `.github/workflows/refresh-data.yml`
(`npm run data`). The refresh is all or nothing, so a failed or throttled run never ships partial files. The symbol
directory is rebuilt on demand with `npm run symbols` (Python 3, standard library only); raw downloads go to the
gitignored `.cache/symbols` folder and only the compact directory is committed.

## Ticker search

The add-ticker and benchmark fields suggest matches as you type, by ticker or by name. The directory covers:

- **US stocks and funds.** Common stocks listed on the NYSE and the Nasdaq Global Select and Global markets, and
  exchange-traded funds on all US exchanges. Dated, buffered, leveraged and option-income funds, preferred shares,
  warrants, rights and units are left out unless an index or the popular-fund list names them, which keeps the file
  small. Members of the S&P 500, Nasdaq-100 and S&P 600 are tagged and rank first, along with about 200
  widely held funds chosen by hand.
- **International shares.** The members of the Euro Stoxx 50, FTSE 100, DAX, CAC 40, Nikkei 225, SMI, IBEX 35, AEX,
  BEL 20, OMXS30, OMXH25, MDAX and TecDAX in their home listing and currency (SAP.DE in euros, 7203.T in yen,
  III.L in pence).
- **Market indexes.** 53 benchmarks such as ^GSPC, ^FTSE, ^N225 and ^STOXX50E. An index level leaves out dividends,
  and the app says so when one is in a portfolio.
- **Crypto.** About 35 large cryptocurrencies against the dollar, and bitcoin and ether in a few other currencies.
  Stablecoins are left out.

Any other Yahoo Finance ticker can still be typed in full; it is looked up live when the host runs the price
function. The search runs in the browser; the directory is downloaded once, the first time the field gets focus.

## Importing holdings from a broker

Import holdings from a broker reads a positions file and turns it into weights. The file is read in the browser tab and
is never uploaded. Supported:

| Source | File | Notes |
| :--- | :--- | :--- |
| Fidelity | Positions download (`Portfolio_Positions_*.csv`) | Several accounts are combined; the disclaimer lines at the end are ignored |
| Schwab | Positions export, one account or all accounts | Repeated tables per account are combined; Cash & Cash Investments and Account Total rows are not holdings |
| Vanguard | `OfxDownload.csv` | Reads the holdings table and stops at the transactions table below it |
| Interactive Brokers | Activity statement (CSV) or a Flex query of open positions | Uses the listing exchange to find the right ticker (SAP on IBIS becomes SAP.DE) and keeps each position's currency |
| Robinhood | Activity report | Robinhood has no positions export, so the app adds up buys, sells, transfers and splits per ticker and values the shares at the latest close. Shares bought before the report's start date are missing, and the preview says so |
| Any other | CSV with a Symbol or Ticker column and a Quantity, Value or Weight column | Commas, semicolons or tabs; a decimal comma is recognised in semicolon files |

Weights come from market value when the file has it, otherwise quantity times price, otherwise quantity times the
latest close. Positions in other currencies are compared at the latest exchange rate. Cash and money market funds,
options, bonds and CDs (anything without a ticker or with a CUSIP), short positions and pending activity are listed
as left out with the reason. Share classes are rewritten the way Yahoo writes them (BRK.B becomes BRK-B). The preview
lets you untick rows and correct tickers before anything changes, and the import can be undone. Realistic example
files for every format are in `src/core/fixtures/brokerage/` and are covered by `src/core/positions.test.ts`; they are
made up, not real accounts.

## Portfolios in more than one currency

Base currency in the backtest settings converts every price into one currency before anything is calculated, so the
returns include currency moves, as they would for an investor who spends that currency. A US fund seen by a euro
investor falls when the euro strengthens. The conversion uses Yahoo Finance's daily rates against the dollar
(`EURUSD=X` is dollars per euro), crossed through the dollar for any other pair. A rate is carried forward over at
most five calendar days, for example over a holiday; a longer hole in the rate history is not filled and shows up as
a gap. London prices quoted in pence (GBp) are divided by 100. Uploaded price files ask for their currency.

Yahoo's daily rate history has a few bad fixings that jump and return the next day, mostly in 2008: EUR/USD shows
+17% on 8 December 2008 and -13% the day after, which never happened. Converted into euros, a short-Treasury fund would
show a 16% day. `cleanRateSeries` in `src/core/fx.ts` leaves out a fixing when the move into it is at least 3%, at
least four times the typical daily move of the six weeks around it, and the next fixing gives back 70% to 140% of it;
that day is then priced with the previous rate, as a holiday would be. Real shocks that did not reverse, such as the
Swiss franc in January 2015 or the pound after the 2016 vote, are kept, and so are the large swings of the Australian
dollar in late 2008, which were real. The rule removes ten fixings from the bundled files (five EUR, three JPY, one CHF
and one CAD, on 1 January 2021). Each of the ten was checked against the Federal Reserve's H.10 noon rates, where the
same day moved by 2.3% or less. The weekly refresh applies the same rule, live rates for other currencies are cleaned
when they load, and the coverage notes say when a fixing inside the chosen period was left out. A test fails if a
bundled rate file contains such a spike again.

Importing a positions file reads a quotation mark inside an unquoted cell (`SAMSUNG 65" TV`) as a character, as
RFC 4180 readers do, and warns when an unmatched quotation mark pulls several lines into one cell. Files with more
than 20,000 rows are refused, and the preview shows the 200 largest positions.

## When the data are incomplete

Riskope uses only days on which every holding and the benchmark have a price, and it never fills in or smooths
prices. Instead of trimming silently, the app reports what that costs:

- **A ticker that stopped trading** (no price for ten days while the others continue) usually means a delisting,
  merger, rename or exchange move. The results end on its last day, and a warning above the results says so and
  offers to remove it.
- **A late starter** that moves the start date is named with the years of history it costs. It becomes a warning when
  more history is left out than is used.
- **Gaps** of more than ten calendar days inside the period are listed, including those that come from a hole in the
  exchange-rate history (Yahoo has only one EUR and JPY rate between 30 July and 25 August 2008).
- **Skipped days**, when markets close on different holidays or crypto trades at weekends, are counted per holding.
  The price change over a skipped day is counted on the next shared day, so no gain or loss is lost.
- **Short shared histories** under three years get a warning.
- **Market indexes** get a note that their levels exclude dividends.

The Data coverage card at the bottom of the Overview lists each holding's source (bundled snapshot, live lookup or
your file), currency, first and last price, days without a price and gaps.

## Live prices

The Live tab reads today's prices through `/api/intraday`, which wraps Yahoo's chart endpoint with
`range=1d&interval=5m`. Each answer holds the latest session's five-minute bars, the last price with its time stamp and
the previous close. The portfolio value assumes the starting amount from the sidebar was invested with the current
weights at each holding's previous close. A holding in another currency also moves with the exchange rate into the base
currency since that rate's own previous close (for example `EURUSD=X`). Holdings from uploaded files have no live price
and are left out, with the others scaled up.

Markets in one portfolio do not share a day: Tokyo's session ends before New York's begins. The chart therefore shows
the last 24 hours of data, and each holding stays at its previous close until its own session starts.

How old the prices are is measured, not assumed: it is the median age of the newest price over the markets that are
open. Yahoo delays many exchanges, typically by 15 to 20 minutes outside the US, and the edge cache adds up to a minute.

Open and closed come from rule-based calendars in `src/core/markets.ts` for New York (NYSE and Nasdaq), Frankfurt
(Xetra), London, Euronext, Milan, Zurich, Madrid, Stockholm, Helsinki and Tokyo, plus crypto (always open) and
currencies (Sunday 17:00 to Friday 17:00 New York time). They include public holidays, the NYSE's one-off closures that
are already known, and scheduled early closes for New York, London, Euronext and Madrid. Early closes in Stockholm and
Helsinki and closures announced at short notice are not included. For any other exchange the open state comes from the
session Yahoo reports, which has the hours but not the holidays. Futures such as `GC=F` also use Yahoo's session,
because they trade almost around the clock rather than on the stock exchange's hours. Pre-market and after-hours
trading counts as closed.

A request that gets no answer within 15 seconds is dropped and retried with the usual backoff, and Pause, Resume and
Refresh now drop a request that is still waiting. Only an HTML page with status 200 or 404, which is what a static
host without the function serves, is read as a missing function. A timeout from the function host (504), a rate limit
(429) or another server error is treated as temporary, so live prices resume when the upstream recovers.

`npm run check:calendars` compares the calendars with the days on which Yahoo has a daily bar for one index or share per
exchange, from January 2023 to the end of November 2026 (10,220 exchange weekdays). Before any correction the rules
disagreed on one day: the extra London bank holiday for the coronation on 8 May 2023, which no rule can predict. It was
then added as a known one-off, so the 100% agreement after that change is not an independent test. Indexes are poor
witnesses on Yahoo for Zurich, Stockholm and Helsinki (their series have holes on normal trading days), so the check uses
a share listed there instead. The check cannot see early closes, and it says nothing about years after 2026 beyond the
rules being the same.

## DATA_SOURCES

| Dataset | Used for | Source | Licence |
| :--- | :--- | :--- | :--- |
| Daily prices and exchange rates | Bundled snapshot, live lookups, exchange rates | Yahoo Finance chart API, `https://query1.finance.yahoo.com/v8/finance/chart/<SYMBOL>` | Yahoo terms of service; personal, non-commercial use. Not redistributed beyond the bundled snapshot of daily closes |
| Federal Reserve H.10 daily exchange rates | A one-off check that the rate fixings `cleanRateSeries` removes were not real moves (not used by the app, not committed) | FRED via `https://cdn.jsdelivr.net/gh/datasets/exchange-rates@main/data/daily.csv` | Public domain (US government data); the packaged dataset is ODC-PDDL-1.0 |
| Intraday prices | Live view: five-minute bars, last price, previous close, regular session | Yahoo Finance chart API, `https://query1.finance.yahoo.com/v8/finance/chart/<SYMBOL>?range=1d&interval=5m` | Yahoo terms of service; personal, non-commercial use. Nothing is stored or committed |
| Real-time US quotes (optional) | Live view last price for US stocks and ETFs, only when the host sets `FINNHUB_API_KEY` | Finnhub quote API, `https://finnhub.io/api/v1/quote?symbol=<SYMBOL>` | Finnhub terms of service; free plan for personal use. Nothing is stored or committed |
| Exchange calendars | Open and closed status, holidays, early closes | Rules written from each exchange's published trading calendar (NYSE, Deutsche Börse Xetra, London Stock Exchange, Euronext, Borsa Italiana, SIX, BME, Nasdaq Nordic, Japan Exchange Group) and Japan's national holiday law | This repository, MIT |
| NASDAQ-listed securities | US stocks and funds in the search directory | `https://cdn.jsdelivr.net/gh/datasets/nasdaq-listings@main/data/nasdaq-listed-symbols.csv` (from the NASDAQ Trader symbol directory) | ODC-PDDL-1.0 |
| NYSE and other listed securities | US stocks and funds in the search directory | `https://cdn.jsdelivr.net/gh/datasets/nyse-other-listings@main/data/other-listed.csv` (from the NASDAQ Trader symbol directory) | ODC-PDDL-1.0 |
| S&P 500 constituents | S&P 500 tag and ranking | `https://cdn.jsdelivr.net/gh/datasets/s-and-p-500-companies@main/data/constituents.csv` (from Wikipedia) | CC BY-SA 4.0 |
| Index members with Yahoo symbols | Nasdaq-100 and S&P 600 tags; international index members | pytickersymbols 1.17.10, `https://pypi.org/project/pytickersymbols/` (compiled from Wikipedia) | MIT (package); the underlying Wikipedia lists are CC BY-SA 4.0 |
| Market indexes, crypto pairs, popular funds | Hand-picked lists in `scripts/symbols/build_symbols.py`, each index and crypto pair checked against the Yahoo chart API for its name and currency | This repository | MIT |

Because the S&P 500 and index-membership tags come from Wikipedia lists, `public/data/symbols.json` is distributed
under CC BY-SA 4.0 with attribution to the sources above; the code in this repository stays under the MIT licence.
