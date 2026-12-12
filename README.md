# Replication and Extension of Acemoglu, Johnson & Robinson (2001)

> This repository continues [aida575/AJR-2001-replication](https://github.com/aida575/AJR-2001-replication), where the replication (R) and the extension (Python, Section 5) were developed. The full commit history is preserved.

Paper: Acemoglu, D., Johnson, S. & Robinson, J. A. (2001), "The Colonial Origins of Comparative Development: An Empirical Investigation", *American Economic Review* 91(5), 1369-1401.
Replication package of the authors: https://economics.mit.edu/people/faculty/daron-acemoglu/data-archive

This repository contains two parts:

- **Replication (R):** `replication.R` replicates Figure 1 (reduced form), Figure 3 (first stage) and Table 4 (IV regressions of log GDP per capita, Panels A-C, columns 1-9). Output goes to `output/`.
- **Extension (Python):** `AJR_section5_results.ipynb` re-estimates the baseline 2SLS with income measured in other years and in an extended sample (Section 5 of the report). Output goes to `results/` and `figures/section5/`. See [Extension](#extension-section-5) below.
- **Website:** `web/` presents the results, with a world map of settler mortality, as a static site (GitHub Pages) and as a Streamlit app. See [Website](#website) below.

## Data
The original datasets are available from the MIT Data Archive (https://economics.mit.edu/people/faculty/daron-acemoglu/data-archive) of Daron Acemoglu.
The datasets used for the replication are included in the data/ folder as maketable1.zip and maketable4.zip. The ZIP archives contain only the original Stata datasets, without the authors' original scripts. The master script reads the Stata datasets directly from the ZIP archives. The original datasets remain unchanged, and all data processing and sample selection are performed in the script.

The input data for the extension are included in data/source/, with the corresponding sources documented in data/source/README.md.

## Folder Structure
```
AJR-2001-replication/
├── replication.R                  # Replication: master script (R)
├── AJR_section5_results.ipynb     # Extension: notebook (Python)
├── AJR-2001-replication.Rproj      # RStudio project
├── README.md
├── .gitignore                     # Git exclusions
├── data/
│   ├── maketable1.zip             # Original authors' data
│   ├── maketable4.zip             # Original authors' data
│   └── source/                    # Extension input data (included; see data/source/README.md)
├── output/                        # Replication output (automatically created)
├── results/                       # Extension tables (created by the notebook)
├── figures/section5/              # Extension figure (created by the notebook)
└── web/                           # Website (see Website below)
```

`replication.R` generates the following files in the `output/` folder:

- `figure1_R.png` and `figure3_R.png`
- `table4_panel_A_R.csv`, `table4_panel_B_R.csv`, and `table4_panel_C_R.csv`
- `session_info.txt`

Missing-value counts and summary statistics are displayed in the R console.

## Software
R 4.6.1 (RStudio 2026.10.1); packages `haven` 2.5.5, `AER` 1.2.17, `ggplot2` 4.0.3. The versions used are also recorded in `output/session_info.txt` when the script runs.

## How to run
1. Install R (and RStudio if using the RStudio project).
2. Download or clone this repository.
3. Open `AJR-2001-replication.Rproj` in RStudio.
4. Open `replication.R` and click **Source** to run the entire script.

Alternatively, run `Rscript replication.R` from the project directory in a terminal.

The script automatically installs missing R packages, loads the original datasets, checks missing values, calculates summary statistics, and reproduces Figures 1 and 3 and Table 4 (Panels A–C, columns 1–9).
All steps are executed sequentially in a single master script, `replication.R`. No additional scripts are required.

The generated figures, tables, and software version information are saved in the `output/` folder. Missing-value counts and summary statistics are displayed in the R console.

## Data Check (Summary Statistics and Missing Values)
The script reports missing-value counts for the original datasets and summary statistics for the samples used in Figures 1 and 3 and the Table 4 baseline sample. These results are displayed in the R console.
The Table 4 baseline sample contains 64 countries. The number of observations varies across specifications due to sample restrictions and missing values.

## Samples
- **Table 4 and Figure 3:** The 64 base-sample countries (`baseco == 1`).
- **Figure 1:** The paper reports 75 countries. Since the replication files do not provide a figure-specific sample indicator, six countries (FRA, GBR, CHN, KOR, THA and SUR) were excluded from maketable1.dta based on a visual comparison with the published figure. This yields the reported 75 observations.
The figures are reconstructed using the available data and the information reported in the paper.

## Extension (Section 5)

`AJR_section5_results.ipynb` re-estimates AJR's baseline 2SLS (Table 4, column 1) with income measured in 1970, 1975, 1980, 1995, 2000, 2009 and 2025, and in a sample extended by seven Middle Eastern countries with an oil-rich indicator. It tests H0: β_t = 0, H0: β_t = 0.94 and H0: β_t = β_s (long run and crisis windows) with two-sided t-tests and homoskedastic standard errors, as in AJR.

**Data:** all inputs are in `data/source/` (sources in `data/source/README.md`); nothing is downloaded.

**Output:**
- `results/table2.csv`, `results/table2.tex`: estimates by year and sample (Section 5 table and Appendix).
- `results/change_tests.csv`: tests of change in β (Appendix).
- `results/countries.csv`: settler mortality by country (AJR data and the seven imputed countries), used by the website map and figures.
- `results/estimation_sample.csv`, `results/t_critical.csv`: estimation sample (samples A–C, income in every year) and 5% critical values of the t distribution, used by the website's live regression.
- `figures/section5/beta_by_year.png`: coefficient by year.

**How to run** (Python 3.9.6, `numpy` 2.0.2, `pandas` 2.3.3, `scipy` 1.13.1, `matplotlib` 3.9.4; takes a few seconds):
```
pip install numpy pandas scipy matplotlib nbconvert ipykernel
python3 -m nbconvert --to notebook --execute --inplace AJR_section5_results.ipynb
```
Alternatively, open the notebook and choose **Run All**.

## Website

`web/` holds two versions of the same site: Home, Map (settler mortality), Main Results of the Paper and Explore Yourself & Our Extension.

- `web/build_data.py` reads `output/`, `results/` and `web/shared/` (texts, colors, map layers) and writes the data of both apps. It uses only the Python standard library and checks that the live estimator (`web/streamlit_app/estimator.py`) reproduces every number of Tables 2–4 and the slopes of Figures 1–2.
- Live regression ("Explore Yourself"): 2SLS for any income year, sample and control, estimated in the browser (`web/pages/assets/estimator.js`) or by Streamlit with the notebook's formulas. `node web/tests/check_estimator.js` checks that the JavaScript and Python versions agree.
- `web/pages/`: static site for GitHub Pages, deployed by `.github/workflows/pages.yml` on every push to `main` (one-time setup: Settings → Pages → Source: GitHub Actions).
- `web/streamlit_app/`: Streamlit app (Streamlit Community Cloud: main file `web/streamlit_app/app.py`, requirements in the same folder). It only reads precomputed files; the background dot map of the static site is loaded by the component in `web/streamlit_app/bgmap/`.
- `.github/workflows/keep-awake.yml`: opens the Streamlit app every 8 hours so that Community Cloud does not put it to sleep (after 12 hours without visits). One-time setup: Settings → Secrets and variables → Actions → Variables → `STREAMLIT_URL` = the app's address.

```
python3 web/build_data.py                                  # after re-running the R script or the notebook
python3 -m http.server 8000 -d web/pages                   # static site: http://localhost:8000
python3 -m streamlit run web/streamlit_app/app.py          # Streamlit: http://localhost:8501
```
