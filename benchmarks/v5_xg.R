# The xG models as they were in v5, kept so that v6 can be compared with them.
xg_inputs_v5 <- function(shots) {
  types <- c("Default", "Backhand", "Slap", "Snap", "Tip", "Wrist")
  mutate(shots, shot_type = factor(if_else(shot_type %in% types, shot_type, "Default"), types),
         strength = factor(strength, c("ev", "pp", "sh")), from_center = abs(y_att),
         behind_net = as.integer(x_att > 89), outside_zone = as.integer(x_att < 25),
         across(c(rebound, quick, side_change), as.integer), goal = as.integer(is_goal))
}
xg_matrix_v5 <- function(shots) model.matrix(
  ~ log(distance + 1) + distance + angle + I(angle^2) + distance:angle + behind_net + outside_zone + shot_type +
    shot_type:distance + rebound + side_change + quick + event_speed + strength, data = xg_inputs_v5(shots))[, -1, drop = FALSE]
