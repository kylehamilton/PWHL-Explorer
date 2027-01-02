# See the site on your own computer.
# In the Terminal: Rscript preview.R (press Ctrl+C to stop)
# In the RStudio Console: source("preview.R") (run servr::daemon_stop() to stop)
# Opening index.html directly does not work: browsers block the data files.

address <- "http://127.0.0.1:4321"
needed <- c("site/index.html", "site/js/main.js", "site/data/meta.json")
missing <- needed[!file.exists(needed)]
if (length(missing)) {
  stop(
    "Cannot find ",
    paste(missing, collapse = ", "),
    "\nR is looking in ",
    getwd(),
    "\nOpen the unzipped pwhl-site folder as an RStudio project, then try again.",
    call. = FALSE
  )
}

# List any player photos, so the site knows which ones exist.
photos <- list.files("site/photos", pattern = "^[0-9]+\\.(jpg|jpeg|png|webp)$", ignore.case = TRUE)
jsonlite::write_json(photos, "site/photos/list.json")

message("Open ", address, " in Chrome, Edge or Firefox.")
servr::httd("site",
            port = 4321,
            browser = FALSE,
            daemon = interactive())
if (interactive())
  utils::browseURL(address)
