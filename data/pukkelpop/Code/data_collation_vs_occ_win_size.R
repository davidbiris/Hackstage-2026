### This script is identical to choice_data_collation.R, except that it 
### generates collated choice data for a variety of occupancy smoothing window 
### widths.  This is part of the series of scripts to check whether the window 
### width parameter for averaging occupancies over time has an effect on the 
### final parameter estimates.

### Requires that occupancy_extractor.R, dest_seq_extractor.R, 
### distance_extractor.R, and desirability_extractor.R have run successfully.

### Must be run before clean_mod_cal_vs_win_size.R and confl-mod_cal_vs_win_size.R.

rm(list = ls()) # Clear variables from global environment before proceeding.

dest_seq_WiFiPi_treatment <- function(filename) {
  
  ### Reads in destination sequence data generated from dest_seq_extractor.R 
  ### and pulls out the chosen and current destination, and decision time 
  ### sequences for each device.
  
  ### Requires:
  ### 1. The name of the destination sequence output file.
  
  ### Returns a list containing three lists, the first being of decision 
  ### time sequences, the second one for chosen destination sequences, and a 
  ### third one containing current destinations.  Each item in a list corresponds 
  ### to a device.  The order of devices in each list corresponds with each other.
  
  # Read in data from the file.
  full_data <- readLines(filename) 
  
  # Remember, the first line is metadata.
  line_start <- 2
  
  ## First, determine the number of devices present.
  
  # For this data, the device ID lines are every fifth line.
  ent_lines <- seq(line_start, length(full_data), by = 5)
  # Remove these lines from the data.
  data <- full_data[-ent_lines]
  # Now we can calculate the total number of devices which have made at least
  # 1 choice in the simulation.
  num_ent <- (length(data) - 1) / 4
  # The lines with decision times are the first lines for each device.  Now that 
  # the device ID lines have removed, these are every fourth line.
  dec_time_lines <- data[seq(line_start, length(data), by = 4)]
  # The lines with decision times are the second lines for each device.  Now that 
  # the device ID lines have removed, these are every fourth line.
  arr_time_lines <- data[seq((line_start + 1), length(data), by = 4)]
  # The lines with decision times are the third lines for each device.  Now that 
  # the device ID lines have removed, these are every fourth line.
  curr_dest_lines <- data[seq((line_start + 2), length(data), by = 4)]
  # The lines with decision times are the fourth lines for each device.  Now that 
  # the device ID lines have removed, these are every fourth line.
  chos_dest_lines <- data[seq((line_start + 3), length(data), by = 4)]
  
  # Initialise lists for decision and arrival times, and the chosen and current 
  # destination sequences.
  decision_times <- list()
  arrival_times <- list()
  current_destinations <- list()
  chosen_destinations <- list()
  
  # For every device...
  for (i in 1:num_ent) {
    #...extract the corresponding sequences.
    # Each line is comma-separated decision time values, so split them accordingly.
    dec_time_pieces <- strsplit(dec_time_lines[i], split = ",")
    arr_time_pieces <- strsplit(arr_time_lines[i], split = ",")
    curr_dest_pieces <- strsplit(curr_dest_lines[i], split = ",")
    chos_dest_pieces <- strsplit(chos_dest_lines[i], split = ",")
    
    # Create a vector to collect the numeric decision and arrival times.
    dec_times <- integer(length = length(dec_time_pieces[[1]]))
    arr_times <- integer(length = length(dec_time_pieces[[1]]))
    # Create a vector to collect the current destination values.
    curr_dests <- integer(length = length(chos_dest_pieces[[1]]))
    # Create a vector to collect the chosen destination values.
    dec_dests <- integer(length = length(curr_dest_pieces[[1]]))
    
    # For each element in the sequences...
    for (j in 1:length(dec_times)) {
      #...record it to the vectors.
      dec_times[j] <- as.integer(dec_time_pieces[[1]][j])
      arr_times[j] <- as.integer(arr_time_pieces[[1]][j])
      curr_dests[j] <- as.integer(curr_dest_pieces[[1]][j])
      dec_dests[j] <- as.integer(chos_dest_pieces[[1]][j])
    }
    
    # Write the sequences for this device to the corresponding lists.
    decision_times[[i]] <- dec_times
    arrival_times[[i]] <- arr_times
    current_destinations[[i]] <- curr_dests
    chosen_destinations[[i]] <- dec_dests
  }
  
  # Return the lists giving the decision and arrival times, and chosen and 
  # current destination sequences for every device.
  return(list(decision_times, arrival_times, current_destinations, chosen_destinations))
}

choice_occ_des_extractor <- function(choices, times, filename) {
  
  ### Uses the destination choices made by all devices, the times at which these 
  ### choices were made, and the occupancies of each destination at each 
  ### decision time to find the occupancies of all the destinations at the 
  ### decision times and the occupancy of the chosen destination at these times 
  ### for one simulation.  This is used in subsequent model calibration.
  
  ### Requires:
  ### 1. A list of decisions, one item in the list corresponds to all the choices 
  ### made by one device.
  ### 2. A list of decision times which corresponds to the choices made in the first 
  ### argument.  Each item is the times at which one device makes choices.
  ### 3. The filepath to the destination occupancy file.
  
  ### Returns a matrix of the occupancies of every destination at each decision 
  ### time of every device.
  
  ## First, find the occupancy of all destinations for all measurement times.
  
  # Read in the destination occupancies over entire day.
  dest_data <- as.matrix(read.table(file = filename, sep = ",", header = T))
  # Separate the measurement times from the occupancies.
  all_times <- dest_data[, 1]
  dest_quant <- dest_data[, 2:ncol(dest_data)]
  # Total number of possible destinations.
  num_dest <- ncol(dest_quant)
  
  ## Now find the chosen destination occupancy and the occupancy of all 
  ## destinations at each decision time.
  
  # Initialise the matrix of occupancies for all choices.
  dest_quant_all_dest <- matrix(nrow = 0, ncol = num_dest)
  
  # For every device...
  for (i in 1:length(choices)) { 
    #..pick out it's destination and decision time sequences.
    entity_sequence <- choices[[i]]
    entity_times <- times[[i]]
    
    # If the length of the destination sequence is not the same length as that
    # of the corresponding decision times of a device...
    if (length(entity_sequence) != length(entity_times)) {
      #...then skip the device.
      print(paste("Skipping destination sequence for device", i))
      next
    }
    
    # For each decision time in the sequence for the device...
    for (j in 1:length(entity_sequence)) {
      #...find the measurement time corresponding to said decision time...
      choice_time_ind <- which(all_times == entity_times[j])
      #...and find the occupancies of all destinations at that decision time.
      quant_at_choice_time <- dest_quant[choice_time_ind,]
      
      # Add the destination occupancies for this choice time to the matrix.
      dest_quant_all_dest <- rbind(dest_quant_all_dest, quant_at_choice_time)
    }
  }
  
  # Return the matrix of occupancies of all destinations at every decision time.
  return(dest_quant_all_dest)
}

## Extract all the detector names from the file names from day 1.  These 
## detectors are present in all other days.

# Set current working directory to day 1.
setwd("insertfilepathhere/Published_Data/Raw/day1") # Edit as needed.
# List the names of all files in this directory, they contain detector/destination names.
all_files <- list.files()
data_files <- grep(pattern = "anon", all_files, value = T)
# Split the names by '-' to separate information.
name_split <- strsplit(data_files, split = "-")
# Detector names are the first part.
detectors <- sapply(name_split, "[", 1)
# Remove detectors at thoroughfares.
destinations <- detectors[-seq(5, 10)]
# State which detectors are not destinations.
not_dests <- detectors[seq(5, 10)]

## Extract the number of days where choice data is available.

# Set current working directory to parent directory containing all processed data.
setwd("insertfilepathhere/Published_Data/Processed") # Edit as needed.
# List each day available.
all_days <- list.dirs(recursive = F, full.names = F)
most_days <- all_days[-length(all_days)]
# Convert directory names into more human-friendly versions.
day_strings <- c("Day 1", "Day 2", "Day 3", "Day -1")

# Read in the normalised distances between each pair of destinations.
distances <- read.table(file = "norm_dest_dists.txt", sep = ",", 
                        row.names = destinations, col.names = destinations)
# Create filename pieces for the output files for the cleaned and conflicted 
# choice sequences.
out_file_piece <- c("_all_choice_data.csv", "_confl_all_choice_data.csv")
# State the filename pieces for the files containing the cleaned and conflicted 
# choice sequences.
ds_file_piece <- c("_trunc_dest_seq.txt", "_confl_trunc_dest_seq.txt")
# Vector containing the different averaging window widths.  Note that 5400 is 
# the width used for generating the results in Section 3.2 of the accompanying 
# paper.
av_int <- c(1800, 3600, 5400, 7200, 9000, 10800)

# For cleaned and conflicted choice sequences (in that order)...
for (b in 1:length(ds_file_piece)) {
  #...for each collection day...
  for (a in 1:length(most_days)) {
    #...set the current working directory to the correct day.
    setwd(paste0("insertfilepathhere/Published_Data/Processed/", most_days[a])) # Edit as needed.
    # List all files present.  There should be one for each detector for this day.
    al_file <- list.files()
    # Select only destinations with desirability data from this directory/day.  
    desire_files <- grep(pattern = "des.txt", al_file, value = T)
    # Ignore the files giving binary desirability.
    des_files <- grep(pattern = "bin", desire_files, value = T, invert = T)
    # Extract the names of all detectors with at least one measurement on this day.
    dat_fil_name <- strsplit(des_files, split = "_")
    fil_nam <- sapply(dat_fil_name, "[", 1)
    # Find any processed files for detectors which are not destinations.
    imposter <- fil_nam %in% not_dests
    # Remove non-destinations from the detector names vector.  Should now include 
    # only destinations with at least one measurement.
    red_fil_nam <- fil_nam[!imposter]
    
    # Now read in the desirability data over all measurement times.
    des_file <- paste0("all_desire_", most_days[a], ".txt")
    # Read in the destination sequences of all devices for this survey and 
    # spit out a list of three lists: the first being the decision times, the 
    # second the chosen destination sequences, and finally the current 
    # destination sequences, for all devices.
    dest_seq <- dest_seq_WiFiPi_treatment(filename = paste0(most_days[a], 
                                                            ds_file_piece[b]))
    # Calculate the total number of choices made for this day.
    num_choice <- sum(sapply(dest_seq[[1]], length))
    # Extract the desirabilities at each decision time.
    dest_des <- choice_occ_des_extractor(choices = dest_seq[[4]], 
                                         times = dest_seq[[2]],
                                         filename = des_file)
    
    # For each device...
    for (i in 1:length(dest_seq[[1]])) {
      #...determine how many choices they make.
      dest_seq_len <- length(dest_seq[[1]][[i]])
      
      # Initialise a numeric matrix to store the distances from the device's 
      # current destination/initial position to every other destination for 
      # each of this device's choices.
      des_dists <- matrix(NA, nrow = dest_seq_len, ncol = ncol(distances))
      
      # For each choice made by this device...
      for (j in 1:dest_seq_len) {
        #...find the device's current destination/position in the environment 
        # when this choice was made...
        curr_dest <- dest_seq[[3]][[i]][j]
        curr_dest_nam <- detectors[curr_dest]
        #...and find the corresponding row in the distance matrix.
        row_num <- which(row.names(distances) == curr_dest_nam)
        dists <- as.numeric(distances[row_num, ])
        
        # The distances from other destinations depends on the device's 
        # current destination.  Remember that the first row of the matrix is for 
        # the initial position and the destinations have been zero-indexed.
        des_dists[j, ] <- dists
      }
      
      # If this is the first device...
      if (i == 1) {
        #...then initialise the data structures which will hold the distances.
        all_des_dists <- des_dists
      }
      # Otherwise, if this is not the first device...
      else {
        #...append the distances for this device's choices to the respective 
        # data structures.
        all_des_dists <- rbind(all_des_dists, des_dists)
      }
    }
    
    # For each window width...
    for (k in 1:length(av_int)) {
      #...read in the smoothed normalised occupancies.
      occ_file <- paste0("norm_roll_av_occ_win=", av_int[k], "_", most_days[a], ".txt")
      # State the name of the output file for the collated data.
      out_file <- paste0(most_days[a], "_win=", av_int[k], out_file_piece[b])
      # Extract the occupancies at each decision time.
      dest_occs <- choice_occ_des_extractor(choices = dest_seq[[4]], 
                                            times = dest_seq[[1]],
                                            filename = occ_file)
      # Now combine all the information necessary to calibrate the destination 
      # choice model into one matrix.
      out_dat_struct <- cbind(unlist(dest_seq[[4]]), unlist(dest_seq[[3]]), dest_occs, 
                              all_des_dists, dest_des)
      # Add column names for readability.  The first column is the chosen 
      # destination, the second is the current destination, then the occupancies, 
      # distances, and desirabilities for all destinations are provided.  Each 
      # row represents an individual choice.
      colnames(out_dat_struct) <- c("Chosen destination", "Current destination", 
                                    rep(destinations, times = 3))
      # Are all destinations present for this day?
      full <- T
      # Destination column index.
      ind <- 3
      # Now check whether there are any missing destinations in the final data structure.
      while(full && ind < 11) {
        # If this destination column contains only NA values...
        if (all(is.na(out_dat_struct[, ind]))) {
          #...then remove its occupancy, distance, and desirability columns.
          out_dat_struct <- out_dat_struct[, -seq(ind, by = length(destinations), 
                                                  length.out = 3)]
          # The data structure no longer contains all destinations.
          full <- F
        }
        
        # Increment the destination column index.
        ind <- ind + 1
      }
      
      # Write the final collated choice data structure to file.
      write.csv(out_dat_struct, file = out_file, row.names = F)
    }
  }
}