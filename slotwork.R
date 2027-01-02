# Optional: add goal videos, three stars, lines and broadcasters from SlotWork.
# Run after update.R: Rscript slotwork.R
# Needs pak::pak("kylehamilton/slotworkR"). If anything fails, the site keeps
# what it already has.

if (!requireNamespace("slotworkR", quietly = TRUE)) {
  message(
    "slotworkR is not installed, so there is nothing to add. To install it: pak::pak(\"kylehamilton/slotworkR\")"
  )
  quit(save = "no", status = 0)
}
invisible(lapply(list.files("R", full.names = TRUE), source))
options(slotworkR.rate = 1)
season <- jsonlite::read_json(file.path(settings$data_dir, "meta.json"))$season
tryCatch(
  update_slotwork(settings$data_dir, season),
  error = \(e) message("SlotWork extras were not updated: ", conditionMessage(e))
)
