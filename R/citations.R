# Citations and versions for every R package the site is built with.

package_uses <- c(
  R = "The language everything runs in",
  dplyr = "Table work in every step",
  digest = "Detects changes to source data and model inputs",
  tidyr = "Reshaping tables",
  purrr = "Repeating steps over seasons, teams and players",
  stringr = "Cleaning names, dates and venues",
  tibble = "Tables",
  fastRhockey = "Downloads the league\u2019s play-by-play, box scores and schedule",
  glmnet = "Penalized regressions for xG, projections and win odds",
  mgcv = "The additive xG model",
  xgboost = "The boosted-tree xG model",
  brms = "The Bayesian models of team goals, scoring and talent",
  rstan = "Runs Stan, the sampler behind the Bayesian models",
  posterior = "Checks that the sampler converged",
  pkgbuild = "Checks for the compiler that Stan needs",
  jsonlite = "Writes the files this website reads",
  slotworkR = "Goal videos, three stars, line combinations and broadcasters from SlotWork"
)

# Packages attached with library() or called with ::, read from the code itself.
packages_used <- function(files = c(list.files("R", full.names = TRUE), "update.R", "fit_models.R")) {
  code <- unlist(lapply(files, readLines, warn = FALSE))
  code <- code[!grepl("^\\s*#", code)]
  # slotworkR is optional, so cite it only where it is installed.
  optional <- if (!requireNamespace("slotworkR", quietly = TRUE))
    "slotworkR"
  found <- c(
    str_match_all(code, "library\\((\\w+)\\)") |> map(\(m) m[, 2]) |> unlist(),
    str_match_all(code, "\\b([A-Za-z][\\w.]*)::") |> map(\(m) m[, 2]) |> unlist()
  )
  sort(setdiff(
    unique(found),
    c(
      "base",
      "stats",
      "utils",
      "parallel",
      bayes_packages,
      optional
    )
  ))
}

# Only the weekly script loads these, so their versions are saved with its results.
bayes_packages <- c("brms", "rstan", "posterior", "pkgbuild")

cite_packages <- function(packages = c("R", packages_used())) {
  one <- function(name) {
    base <- name == "R"
    pkg <- if (base)
      "base"
    else
      name
    # The package itself, with its version, then any papers its authors ask for.
    own <- suppressWarnings(citation(pkg, auto = if (base)
      NULL
      else
        TRUE))
    if (!is.null(own$url))
      own$url <- str_split_1(own$url, "[\\s,]+")[1]
    papers <- if (base)
      NULL
    else
      suppressWarnings(citation(pkg))
    title <- \(e) str_remove_all(tolower(unclass(e)[[1]]$title), "[^a-z]")
    is_paper <- vapply(seq_along(papers),
                       \(i) title(papers[i]) != title(own),
                       logical(1))
    papers <- papers[is_paper]
    text <- \(e) str_squish(paste(format(e, style = "text"), collapse = " "))
    bib <- \(e, key) {
      out <- as.character(toBibtex(e))
      out[1] <- sub("\\{.*,$", paste0("{", key, ","), out[1])
      paste(out[nzchar(trimws(out))], collapse = "\n")
    }
    entries <- c(list(own), lapply(seq_along(papers), \(i) papers[i]))
    keys <- paste0(name, c("", if (length(papers))
      paste0("-", seq_along(papers))))
    tibble(
      package = name,
      version = if (base)
        as.character(getRversion())
      else
        as.character(packageVersion(pkg)),
      use = coalesce(unname(package_uses[name]), ""),
      text = list(vapply(
        entries, \(e) gsub("[_*]", "", text(e)), character(1)
      )),
      bibtex = paste(map2_chr(entries, keys, bib), collapse = "\n\n")
    )
  }
  map(packages, one) |> list_rbind()
}
