# Run once on a new computer: Rscript setup.R
install.packages(
  c(
    "brms",
    "digest",
    "dplyr",
    "fastRhockey",
    "glmnet",
    "httr2",
    "jsonlite",
    "mgcv",
    "pkgbuild",
    "posterior",
    "purrr",
    "rstan",
    "servr",
    "stringr",
    "tibble",
    "tidyr",
    "xgboost"
  ),
  repos = "https://cloud.r-project.org"
)

# Optional: goal videos, three stars, lines and broadcasters (slotwork.R).
try({
  install.packages("pak", repos = "https://cloud.r-project.org")
  pak::pak("kylehamilton/slotworkR")
})

# Only the Bayesian models need a compiler. Everything else works without one.
if (!pkgbuild::has_build_tools()) {
  message(
    "\nNo C++ compiler was found. The site, update.R and the other models will work.",
    "\nTo refit the Bayesian models on this computer, install one:",
    "\n  Windows: Rtools, the version that matches your R, from https://cran.r-project.org/bin/windows/Rtools/",
    "\n  Mac: run xcode-select --install in the Terminal"
  )
}
