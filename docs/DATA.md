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

## DATA_SOURCES

| Dataset | Used for | Source | Licence |
| :--- | :--- | :--- | :--- |
| Daily prices and exchange rates | Bundled snapshot, live lookups, exchange rates | Yahoo Finance chart API, `https://query1.finance.yahoo.com/v8/finance/chart/<SYMBOL>` | Yahoo terms of service; personal, non-commercial use. Not redistributed beyond the bundled snapshot of daily closes |
| NASDAQ-listed securities | US stocks and funds in the search directory | `https://cdn.jsdelivr.net/gh/datasets/nasdaq-listings@main/data/nasdaq-listed-symbols.csv` (from the NASDAQ Trader symbol directory) | ODC-PDDL-1.0 |
| NYSE and other listed securities | US stocks and funds in the search directory | `https://cdn.jsdelivr.net/gh/datasets/nyse-other-listings@main/data/other-listed.csv` (from the NASDAQ Trader symbol directory) | ODC-PDDL-1.0 |
| S&P 500 constituents | S&P 500 tag and ranking | `https://cdn.jsdelivr.net/gh/datasets/s-and-p-500-companies@main/data/constituents.csv` (from Wikipedia) | CC BY-SA 4.0 |
| Index members with Yahoo symbols | Nasdaq-100 and S&P 600 tags; international index members | pytickersymbols 1.17.10, `https://pypi.org/project/pytickersymbols/` (compiled from Wikipedia) | MIT (package); the underlying Wikipedia lists are CC BY-SA 4.0 |
| Market indexes, crypto pairs, popular funds | Hand-picked lists in `scripts/symbols/build_symbols.py`, each index and crypto pair checked against the Yahoo chart API for its name and currency | This repository | MIT |

Because the S&P 500 and index-membership tags come from Wikipedia lists, `public/data/symbols.json` is distributed
under CC BY-SA 4.0 with attribution to the sources above; the code in this repository stays under the MIT licence.
