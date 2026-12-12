### This script extracts the binary component of desirability using festival 
### schedules for each destination over each day.  It then multiplies this by 
### the maximum peak occupancy over all days for each destination to obtain 
### desirability. Further details can be found in Section 3.1.3 of the 
### accompanying paper.
 
### Requires that 'occupancy_extractor.R' has run successfully and that schedule 
### files are present in the 'Raw' folder.

rm(list = ls()) # Clear variables from global environment before proceeding.

missing_quant_filler <- function(all_times, all_data) {
  ### Function to infer a quantity over all measured times for each and every 
  ### destination.  Quantities for times which are missing from a given 
  ### destination are interpolated from the infimum of measured times for the 
  ### destination.  I.e. the value measured for the closest measured time before 
  ### the missing time is used.
  
  ### Requires:
  ### 1. A numeric vector of all observed measurement times.
  ### 2. A list containing the quantity for each destination with the 
  ### corresponding measurement times.
  
  ### Returns a list with two items: a matrix of quantities where each column is 
  ### a destination and each row corresponds to an observed measurement time 
  ### sorted chronologically.  The second item is the vector of chronologically 
  ### sorted observed measurement times.
  
  # Find unique measurement times for all destinations and order chronologically.
  all_chron_times <- sort(unique(all_times))
  # Initialise a matrix to store the calculated and inferred quantities for 
  # each destination over each observed measurement time.
  pred_ts <- matrix(nrow = length(all_chron_times), ncol = length(all_data))
  
  # For each possible destination...
  for (d in 1:ncol(pred_ts)) {
    #...if the destination is missing...
    if (is.null(all_data[[d]])) {
      #...then the corresponding column is NA.
      pred_ts[, d] <- rep(NA, times = length(all_chron_times))
    }
    # Otherwise, if the destination has measurements...
    else {
      #...extract the quantities.
      dest_quant <- all_data[[d]]
      # Find the set of times corresponding to those from this destination.
      matches <- which(all_chron_times %in% dest_quant[, 1])
      # Determine the final measurement time for this destination.
      fin_ind <- matches[length(matches)]
      # The corresponding entries in the matrix are updated with the calculated 
      # quantities.
      pred_ts[matches, d] <- dest_quant[, 2]
      
      # If the first entry in this column of the matrix is not a calculated quantity...
      if (matches[1] != 1) {
        #...then the inferred quantities for all times before the first measured 
        # time for this destination are 0.
        pred_ts[1:(matches[1] - 1), d] <- 0
      }
      
      # For each calculated quantity for this destination...
      for (e in 1:(length(matches) - 1)) {
        #...if there is no gap in the matrix between this measured quantity and 
        # the next...
        if (matches[e + 1] - matches[e] == 1) {
          #...then skip this calculated quantity, as there are no missing values 
          # between the two calculated quantities.
          next
        }
        
        # Otherwise, the gaps between this calculated quantity and the next are 
        # filled with the current measured quantity.
        pred_ts[matches[e]:(matches[e + 1] - 1), d] <- pred_ts[matches[e], d]
      }
      
      # If the final measured time for this destination is not the final 
      # measurement time for this day...
      if (fin_ind != nrow(pred_ts)) {
        #...then fill the remaining entries for this destination with zero.
        pred_ts[fin_ind:nrow(pred_ts), d] <- 0
      }
    }
  }
  
  # Add column names for readability.
  colnames(pred_ts) <- names(all_data)
  # Return the full occupancy matrix and the corresponding measurement times.
  return(list(pred_ts, all_chron_times))
}

## Extract all the detector names from the file names from day 1.  These 
## detectors are present in all other days.

# Set current working directory to day 1.
setwd("insertfilepathhere/Published_Data/Raw/day1") # Edit as needed.
# List the names of all files in this directory.
all_files <- list.files()
# All possible detector names come from the raw data files.
data_files <- grep(pattern = "anon", all_files, value = T)
# Split the names by '-' to separate information.
name_split <- strsplit(data_files, split = "-")
# Detector names are the first part.
detectors <- sapply(name_split, "[", 1)
# Remove detectors at thoroughfares.
destinations <- detectors[-seq(5, 10)]
# State which detectors are not destinations.
not_dests <- detectors[seq(5, 10)]


# Set current working directory to parent directory containing all data.
setwd("insertfilepathhere/Published_Data/Raw") # Edit as needed.
# List each day available.
all_days <- list.dirs(recursive = F, full.names = F)
# No itinerary for day -1, so ignore it for this script.
all_days <- all_days[-length(all_days)]
# Convert directory names into more human-friendly versions.
day_strings <- c("Day 1", "Day 2", "Day 3")
setwd("insertfilepathhere/Published_Data") # Edit as needed.
# Read in the peak occupancy for each destination over entire data collection period.
peak_occs <- read.table(file = "dest_max_occs.txt", sep = ",", header = F, row.names = 1)
# Normalise these peaks (and thus the desirability) so that values lie between 0 and 1.
norm_peak_occs <- peak_occs / max(peak_occs)

# For each day...
for (a in 1:length(all_days)) {
  #...set the current working directory to the correct day.
  setwd(paste0("insertfilepathhere/Published_Data/Processed/", all_days[a])) # Edit as needed.
  # List all files present.  There should be one for each detector for this day.
  al_file <- list.files()
  # Select only processed data files from this directory/day.  
  # Note: empty raw files do not have a corresponding processed file!
  dat_file <- grep("processed_data", al_file, value = T)
  # Extract the names of all detectors with at least one measurement on this day.
  dat_fil_name <- strsplit(dat_file, split = "_")
  fil_nam <- sapply(dat_fil_name, "[", 1)
  # Find any processed files for detectors which are not destinations.
  imposter <- fil_nam %in% not_dests
  # Remove non-destinations from the detector names vector.  Should now include 
  # only destinations with at least one measurement.
  red_fil_nam <- fil_nam[!imposter]
  # Store the binary desirability components in this list for later standardisation.
  dest_deses <- list()
  # Initialise the matrix to store all desirabilities at all times on this day.
  all_dest_des <- NULL
  # Valid destination index.
  ind <- 1
  
  # For each destination...
  for (b in 1:length(dat_file)) {
    #...if the detector is at a thoroughfare...
    if (imposter[b]) {
      #...do not include it in the destination data. Note: this ensures that 
      # everything in the succeeding for loop only occurs for destinations.
      next
    }
    
    # Read in the occupancy for this destination.
    occ <- read.table(file = paste0(fil_nam[b], "_occupancy.txt"), sep = ",", 
                      header = T)
    # Only the measurement times are required, so that a corresponding 
    # desirability at each measured time can be inferred.
    # This will ensure that there are both occupancy and desirability values for 
    # every possible arrival and departure time for the subsequent model calibration.
    measure_times <- occ[, 1]
    # Initialise a vector to hold the binary desirabilities.
    desire <- rep.int(0, times = length(measure_times))
    
    # Read in the schedules for this destination for this day from the 'Raw' folder.
    setwd(paste0("insertfilepathhere/Published_Data/Raw/", all_days[a])) # Edit as needed.
    sched <- read.table(file = paste0(fil_nam[b], "_schedule.txt"), sep = ",", 
                        header = T)
    # Reset the current working directory to the 'Processed' folder.
    setwd(paste0("insertfilepathhere/Published_Data/Processed/", all_days[a])) # Edit as needed.
    
    # Convert the measurement times into human-readable format.
    start_times <- as.numeric(as.POSIXct(sched[, 1], tz = "Europe/Brussels"))
    end_times <- as.numeric(as.POSIXct(sched[, 2], tz = "Europe/Brussels"))
    
    # For each scheduled event...
    for (c in 1:length(start_times)) {
      #...Find the measurement times greater than or equal to the start time for 
      # this event.
      t_ind1 <- which(measure_times >= start_times[c])
      # Also find the measurement times less than the end time for this event.
      t_ind2 <- which(measure_times < end_times[c])
      # Select the times which satisfy both of the above constraints.
      t_inds <- t_ind1[t_ind1 %in% t_ind2]
      # Convert the corresponding values of the binary desirability vector to 1.
      desire[t_inds] <- 1
    }
    
    # Combine the binary desirability with the measurement times obtained from 
    # the occupancy file.
    des_out <- cbind(measure_times, desire)
    # Add column names for readability.
    colnames(des_out) <- c("Time / s", "Desire")
    # Write the binary desirabilities for this destination to file.
    write.table(des_out, file = paste0(fil_nam[b], "_bin_des.txt"), sep = ",", 
                row.names = F)
    
    ## Now calculate the desirability from the binary desirability and the 
    ## normalised peak occupancies.
    
    # Calculate desirability.
    desirability <- desire * norm_peak_occs[ind, 1]
    # Combine desirability with the measurement times obtained from the 
    # occupancy file.
    desire_out <- cbind(measure_times, desirability)
    # Add column names for readability.
    colnames(desire_out) <- colnames(des_out)
    # Write the desirabilities for this destination to file.
    write.table(desire_out, file = paste0(fil_nam[b], "_des.txt"), sep = ",", 
                row.names = F)
    
    # If the matrix for all destination desirabilities for this day is absent...
    if (is.null(all_dest_des)) {
      #...specify it as the output for this destination.
      all_dest_des <- desire_out
    }
    # Otherwise, if the matrix for all destination desirabilities for this day exists...
    else {
      #...append the desirabilities for this destination to it.
      all_dest_des <- rbind(all_dest_des, desire_out)
    }
    
    # Some destinations for some days are missing, so we need to find the 
    # correct column in these matrices to place the values.
    colnum <- which(destinations == red_fil_nam[ind])
    dest_deses[[colnum]] <- desire_out
    # Increment the valid destination index.
    ind <- ind + 1
  }
  
  # Add destination names to the list for readability.
  names(dest_deses) <- destinations
  # Add column names to the matrix containing all desirabilities for all 
  # destinations for this day.
  colnames(all_dest_des) <- c("Time / s", "Desirability")
  
  # Interpolate the desirabilities for any missing measurement times.
  full_des <- missing_quant_filler(all_times = all_dest_des[, 1], 
                                   all_data = dest_deses)
  
  # Extract all measurement times and interpolated desirabilities across all 
  # destinations...
  all_chron_times <- full_des[[2]]
  pred_ts <- full_des[[1]]
  #...and combine them into one matrix for this day.
  all_des <- cbind(all_chron_times, pred_ts)
  # Add column names for readability.
  colnames(all_des) <- c("Time / s", destinations)
  # Write the desirabilities of all destination for this day to file.
  write.table(all_des, file = paste0("all_desire_", all_days[a], ".txt"), 
              sep = ",", row.names = F)
}