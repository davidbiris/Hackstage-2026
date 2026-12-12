### This script extracts the sequence of chosen destinations visited by each 
### device separated by day (where applicable). Determines whether a person has 
### visited a destination by how long they spend at the destination.  If a 
### person stays for longer than a given threshold, then they are counted as 
### visiting.  This threshold is chosen by the analyst based on the distribution 
### of durations at all destinations. For further details, see Section 3.1.1 in 
### the accompanying paper. 

### Sequences are processed in the following order: apply stay time constraints, 
### then apply day truncation time then remove conflicts, 
### remove conflicts then apply day truncation time.
 
### Produces four versions of the destination choice sequences: 
### conflicts present with and without day truncation time applied, 
### conflicts removed (cleaned) with and without day truncation time applied.
### All of these have had the stay time constraint applied.
 
### The duration limits for stay times is currently hard-coded here based on the 
### results of stay_time_extractor.R.  The exact values for the thresholds are 
### not believed to have a significant effect on the final model calibration 
### results.

rm(list = ls()) # Clear variables from global environment before proceeding.

# A character vector of colours used for plotting.
hues <- c("black", "red", "blue", "green", "yellow", "purple", "grey", "orange", 
          "pink", "cyan", "aliceblue", "antiquewhite", "aquamarine", "azure", 
          "beige", "bisque", "blanchedalmond", "blueviolet", "brown", "burlywood", 
          "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", 
          "cornsilk", "darkblue", "darkcyan", "darkgoldenrod", "darkgray", 
          "darkgreen", "darkkhaki", "darkmagenta", "darkolivegreen", "darkorange", 
          "darkorchid", "darkred", "darksalmon", "darkseagreen", "darkslateblue", 
          "darkslategray", "darkturquoise", "darkviolet", "deeppink", "deepskyblue", 
          "dimgray", "dodgerblue", "firebrick", "floralwhite", "forestgreen", 
          "gainsboro", "gold", "goldenrod", "gray", "greenyellow", "honeydew", 
          "hotpink", "indianred", "khaki", "lavender", "lavenderblush", "lawngreen", 
          "lemonchiffon", "lightblue", "lightcoral", "lightcyan", "lightgoldenrod", 
          "lightgoldenrodyellow", "lightgray", "lightgreen", "lightpink", 
          "lightsalmon", "lightseagreen", "lightskyblue", "lightslateblue", 
          "lightslategray", "lightsteelblue", "lightyellow", "limegreen", "linen", 
          "magenta", "maroon", "mediumaquamarine", "mediumblue", "mediumorchid", 
          "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen", 
          "mediumturquoise", "mediumvioletred", "midnightblue", "mistyrose", 
          "moccasin", "navajowhite", "navy", "navyblue", "oldlace", "olivedrab", 
          "orange", "orangered", "orchid", "palegoldenrod", "palegreen", 
          "paleturquoise", "palevioletred", "papayawhip", "peachpuff", "peru", 
          "plum", "purple", "rosybrown", "royalblue", "saddlebrown", "salmon", 
          "sandybrown", "seagreen", "seashell", "sienna", "skyblue", "slateblue", 
          "slategray", "springgreen", "steelblue", "tan", "thistle", "tomato", 
          "turquoise", "violet", "wheat", "yellowgreen")

## Extract all the detector names from the file names from day 1.  These 
## detectors are present in all other days.

# Set current working directory to day 1.
setwd("insertfilepathhere/Published_Data/Raw/day1") # Edit as needed.
# List the names of all files in this directory, they contain detector/destination names.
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
# Convert directory names into more human-friendly versions.
day_strings <- c("Day 1", "Day 2", "Day 3", "Day -1")
# The latest measurement time where all detectors are functioning on each day.  
# Entries correspond to the entries in the day_strings vector.  Only day 2 is 
# used here.  The thresholds for the other days are arbitrarily set to the final 
# measurement time.
thresh_time <- c(1345126818, 1345210571, 1345334654, 1345089596)

# For each collection day...
for (a in 1:length(all_days)) {
  #...set the current working directory to the correct day.
  setwd(paste0("insertfilepathhere/Published_Data/Processed/", all_days[a])) # Edit as needed.
  # List all files present.  There should be one for each detector for this day.
  al_file <- list.files()
  # Select only processed data files from this directory/day.  
  # Note: empty raw files do not have a corresponding processed file!
  dat_file <- grep("processed_data", al_file, value = T)
  # Set the filenames for the output files.
  # Destination sequences with conflicts present (see Section 3.1.1 of the 
  # accompanying paper for details).
  confl_ds_file <- paste0(all_days[a], "_confl_dest_seq.txt")
  # Destinations sequences with conflicts present truncated to when all 
  # detectors are operational.
  ct_ds_file <- paste0(all_days[a], "_confl_trunc_dest_seq.txt")
  # Cleaned destination sequences (see Section 3.1.1 of the accompanying 
  # paper for details).
  ds_file <- paste0(all_days[a], "_dest_seq.txt")
  # Cleaned destination sequences present truncated to when all detectors are 
  # operational.
  trunc_ds_file <- paste0(all_days[a], "_trunc_dest_seq.txt")

  # Extract the names of all detectors with at least one measurement on this day.
  dat_fil_name <- strsplit(dat_file, split = "_")
  fil_nam <- sapply(dat_fil_name, "[", 1)
  # Find any processed files for detectors which are not destinations.
  imposter <- fil_nam %in% not_dests
  # Remove non-destinations from the detector names vector.  Should now include 
  # only destinations with at least one measurement.
  red_fil_nam <- fil_nam[!imposter]
  # Destination index.
  ind <- 1
  # Devices with only one measurement counter.
  counter <- 1
  # Devices with only one measurement after being cleaned counter.
  counter2 <- 1
  # Devices with only one measurement after applying the stay time constraints counter.
  counter3 <- 1
  # Devices whose first decision is after the day's threshold time counter after 
  # cleaning.  Only applies to Day 2.
  counter4 <- 1
  # Devices whose first decision is after the day's threshold time counter 
  # before cleaning.  Only applies to Day 2.
  counter5 <- 1
  # Devices with only one chosen destination after all other constraints have 
  # been applied counter.
  counter6 <- 1
  # Valid conflicted sequences before applying day truncation time index.
  index <- 1
  # Valid cleaned sequences before applying day truncation time index.
  incrementer <- 1
  # Valid conflicted sequences after applying stay time constraints index.
  integ <- 1
  # Valid conflicted sequences after applying day truncation time index.
  incrementer2 <- 1
  # Counts the number of conflicted choices present for this day.
  choice_counter <- 1
  # Matrix to hold measurements from all destinations on this day.
  all_day_dests <- NULL
  # Records the devices with only one measurement after applying the stay time 
  # constraints.
  orig_del_devs <- numeric()
  # Records the devices whose first decision is after the day's threshold time 
  # after cleaning.  Only applies to Day 2.
  val_del_devs <- numeric()
  # Records the devices with only one measurement.
  del_devs <- numeric()
  # Records the devices with only one measurement after being cleaned.
  extra_del_devs <- numeric()
  # Records the devices whose first decision is after the day's threshold time 
  # before cleaning.  Only applies to Day 2.
  confl_trunc_del_devs <- numeric()
  # Records the devices with only one chosen destination after all other 
  # constraints have been applied.
  idle_dev <- numeric()
  # Total number of choices after applying stay time constraints.
  num_orig_choices <- 0
  # Records whether each given choice is part of a conflict or not.
  confl_dec <- logical()
  # Records the valid conflicted sequences after applying stay time constraints.
  confl_seq <- list()
  # Records the valid conflicted sequences after applying day truncation time.
  confl_trunc_seq <- list()
  # Records the valid cleaned sequences before applying day truncation time.
  peace_seq <- list()
  # Records the valid conflicted sequences before applying day truncation time.
  trunc_seq <- list()
  
  # For each detector...
  for (b in 1:length(dat_file)) {
    #...read the data collected.
    data <- read.table(file = dat_file[b], header = T, sep = ",")
    
    # If the detector is at a thoroughfare...
    if (imposter[b]) {
      #...do not include it in the destination data.
      next
    }
    
    # Collect data from all destinations for this day into one place.
    # If this is the first destination of the day...
    if (is.null(all_day_dests)) {
      #...initialise the object to hold all the data.
      all_day_dests <- data
    }
    # Otherwise, if this is not the first destination of the day...
    else {
      #...append the data from this destination to the collated data.
      all_day_dests <- rbind(all_day_dests, data)
    }
    
    # Increment the destination index.
    ind <- ind + 1
  }
  
  # Rearrange data into chronological order.
  chron_day_dests <- all_day_dests[order(as.numeric(all_day_dests[, 1])), ]

  # Extract the unique devices detected over the course of this day.
  people <- sort(unique(as.numeric(chron_day_dests[, 3])))

  # For each device...
  for (f in 1:length(people)) {
    #...find the entries in the data which correspond to this device.
    entry_inds <- which(as.numeric(chron_day_dests[, 3]) == people[f])
    # Extract the data for this device.
    entries <- chron_day_dests[entry_inds, ]
    # Count the number of unique destinations visited.
    num_dests <- length(unique(entries[, 4]))
    # Count the number of arrival measurements recorded.
    num_detects <- length(which(entries[, 2] == "I"))
    
    # If the device has at least two measurements associated with it.  This 
    # means that we exclude devices which are either recorded at one 
    # destination throughout data collection or disappear from one destination 
    # without a corresponding appearance measurement...
    if (num_dests > 1 || num_detects > 1) {
      #...find the destinations visited by this device.
      dests <- unique(entries[, 4])
      # Matrix to store all necessary information about the chosen destination 
      # sequence of this device.
      dest_seq_info <- NULL
      
      # For each visited destination...
      for (g in 1:length(dests)) {
        #...isolate the measurements recorded at this destination.
        stay <- as.matrix(entries[which(entries[, 4] == dests[g]), ])
        # Measurement timestamps.
        ts <- as.numeric(stay[, 1])
        # Detection status (either "I" or "O").
        detection <- stay[, 2]
        # Find the instances where a device arrives at the destination.
        starts <- which(detection == "I")
        
        # If this device is never recorded as arriving at this destination...
        if (length(starts) == 0) {
          #...then skip this destination.
          next
        }
        
        # For each appearance of this device at this destination...
        for (h in 1:length(starts)) {
          #...are two successive appearances recorded or not? I.e. does this 
          # appearance not have a corresponding 'O' value?
          same <- detection[starts[h] + 1] == detection[starts[h]]
          
          # If two successive appearances are recorded or the last measurement 
          # is an appearance...
          if (same || starts[h] == nrow(stay)) {
            #...then the start time is the measurement timestamp...
            start_time <- ts[starts[h]]
            #...and the end time is assumes to be the average measurement 
            # update window for the detectors.
            end_time <- start_time + 130
          }
          # Otherwise, if there is a disappearance measurement for this 
          # appearance...
          else if (detection[starts[h] + 1] != detection[starts[h]]) {
            #...then the start time is the appearance timestamp.
            start_time <- ts[starts[h]]
            # The end time is the disappearance timestamp.  Note: this assumes 
            # that a device is not detected at two detectors at once.
            end_time <- ts[starts[h] + 1]
          }
          
          # Time spent by this device at this destination is end time - start time.
          duration <- end_time - start_time
          # Record the destination that this device was recorded at.
          destins <- as.numeric(dests[g])
          # Collate the arrival and departure times, the time spent at the 
          # destination, and the destination ID into one structure.
          out <- c(start_time, end_time, duration, destins)
          
          # If this is the first choice of the first person...
          if (is.null(dest_seq_info)) {
            #...Initialise the matrix.
            dest_seq_info <- matrix(out, nrow = 1, ncol = length(out))
          }
          # Otherwise, if this is not the first choice of the first person...
          else {
            #...append the information regarding this choice to the matrix.
            dest_seq_info <- rbind(dest_seq_info, out)
          }
        }
      }
      
      # If there are new choices from this person...
      if (!is.null(dest_seq_info)) {
        #...then increment the total number of choices accordingly.
        num_orig_choices <- num_orig_choices + nrow(dest_seq_info)
      }
      
      ## Now apply the stay time constraint.
      
      # Isolate the durations.
      durations <- dest_seq_info[, 3]
      # Find the measurement times greater than or equal to the start time.
      t_ind1 <- which(durations >= 236)
      # Also find the measurement times less than the end time.
      t_ind2 <- which(durations < 5354)
      # Select the times which satisfy both of the above constraints.
      t_inds <- t_ind1[t_ind1 %in% t_ind2]
      act_dests <- dest_seq_info[t_inds, ]
      
      # If there is one or less destinations visited by this device after 
      # applying the stay time constraints...
      if (length(act_dests) == 0 || !is.matrix(act_dests)) {
        #...then this device must be marked for removal...
        orig_del_devs[counter3] <- f
        counter3 <- counter3 + 1
        #...no further analysis of this device is needed.
        next
      }
      
      # Now order the remaining chosen destinations by arrival times.
      ord_act_dests <- act_dests[order(act_dests[, 1]), ]
      # Add this chosen destination sequence to the list.
      confl_seq[[integ]] <- ord_act_dests
      # Increment the valid conflicted sequences after applying stay time 
      # constraints index.
      integ <- integ + 1
      
      ## This section creates destination sequences with conflicts that only 
      ## consist of choices below the time threshold for this day.  Used in 
      ## model calibration later.  Because the stay times give the current 
      ## destination rather than the chosen destination, the first choice that 
      ## is cut off by the threshold (if any) must also be included to obtain 
      ## the chosen destination for the final decision made within the time threshold.
      
      # Isolate only the choices made before the day truncation time.
      tcc <- ord_act_dests[which(ord_act_dests[, 2] <= thresh_time[a]), ]
      
      # If this device now has no choices after applying the time threshold...
      if (length(tcc) == 0) {
        #...then this device must be marked for removal.
        confl_trunc_del_devs[counter5] <- f
        trunc_confl_choices <- NULL
        # Increment the devices whose first decision is after the day's 
        # threshold time before cleaning counter.
        # No 'next' command here because the truncated peaceful sequences still 
        # have to be made.
        counter5 <- counter5 + 1
      }
      # Otherwise, if this device has only one choice after applying the time 
      # threshold...
      else if (!is.matrix(tcc)) {
        #...then ensure that this object is a matrix before proceeding.
        trunc_confl_choices <- t(as.matrix(tcc))
      }
      # Otherwise, if this device has more than one choice after applying the 
      # time threshold...
      else {
        #...then don't change anything.
        trunc_confl_choices <- tcc
      }
      
      # If this is the first valid device considered...
      if (!is.null(trunc_confl_choices)) {
        #...if some choices were removed after applying the time threshold...
        if (!(nrow(trunc_confl_choices) == nrow(ord_act_dests))) {
          #...then add the first choice above the threshold to the conflicted choices.
          extra_ct_choices <- rbind(trunc_confl_choices, ord_act_dests[(nrow(trunc_confl_choices) + 1), ])
        }
        # Otherwise, if no choices were removed after applying the time threshold...
        else {
          #...then the conflicting choices are unchanged.
          extra_ct_choices <- trunc_confl_choices
        }
        
        # Add this chosen destination sequence to the list.
        confl_trunc_seq[[incrementer2]] <- extra_ct_choices
        # Increment the valid conflicted sequences after applying day 
        # truncation time index.
        incrementer2 <- incrementer2 + 1
        
        ## To determine which choices in the truncated choice sequence for this 
        ## device are part of a presence conflict.  These must be removed to 
        ## create a 'clean' version of the choice sequence for this device.  The 
        ## cleaned data are used for subsequent calibration.
        
        # For each chosen destination...
        for (c in 2:nrow(extra_ct_choices)) {
          #...extract the time at which the device leaves the previous destination.
          finish_time <- extra_ct_choices[(c - 1), 2]
          # Extract the time at which the device arrives at this chosen destination.
          begin_time <- extra_ct_choices[c, 1]
          
          # If the device leaves the previous destination after arriving at the 
          # chosen destination...
          if (finish_time > begin_time) {
            #...then this choice represents a presence conflict, which must be 
            # recorded for later.
            confl_dec[choice_counter] <- T
          }
          # Otherwise, if the device leaves the previous destination before 
          # arriving at the chosen destination...
          else {
            #...then this choice does not represent a presence conflict.
            confl_dec[choice_counter] <- F
          }
          
          # Increment the counter for the conflicted choices present for this day.
          choice_counter <- choice_counter + 1
        }
      }
      
      ## This section enforces the no presence conflict constraint.  Sequences 
      ## that come out of this will not have any conflicting choices.  The 
      ## sequences have not been truncated by the threshold time in this section.  
      ## That is handled later once conflicts have been removed.
      
      # Initialise a vector which will store the indices of choices that are 
      # involved in presence conflicts.
      del_choices <- NULL
      
      # For each chosen destination...
      for (c in 2:nrow(ord_act_dests)) {
        #...extract the time at which the device leaves the previous destination.
        finish_time <- ord_act_dests[(c - 1), 2]
        # Extract the time at which the device arrives at this chosen destination.
        begin_time <- ord_act_dests[c, 1]
        
        # If the device leaves the previous destination after arriving at the 
        # chosen destination...
        if (finish_time > begin_time) {
          #...if this is the first conflicted choice...
          if (is.null(del_choices)) {
            #...then the first two elements of the vector are the current 
            # destination and the previous one, i.e. the destinations involved 
            # in the conflict.
            del_choices <- c(c - 1, c)
          }
          # Otherwise, if this is not the first conflicted choice...
          else {
            #...then append the destinations involved in the current conflict to 
            # the vector of conflicted destinations.
            del_choices <- append(del_choices, values = c(c - 1, c))
          }
        }
      }
      
      # If this device has presence conflicts...
      if (!is.null(del_choices)) {
        #...then remove the destination choices involved in these conflicts.
        peaceful_seq <- ord_act_dests[-del_choices, ]
      }
      # Otherwise, if this device has no presence conflicts...
      else {
        #...then no choices need be removed.
        peaceful_seq <- ord_act_dests
      }
      
      # If the length of this 'peaceful' sequence is now one or less...
      if (length(peaceful_seq) == 0 || !is.matrix(peaceful_seq)) {
        #...then the device must be removed from the cleaned set of sequences.
        extra_del_devs[counter2] <- f
        # Increment the cleaned one-choice device index.
        counter2 <- counter2 + 1
        # Skip this device for all subsequent analyses.
        next
      }
      
      # Add this chosen destination sequence to the list.
      peace_seq[[incrementer]] <- peaceful_seq
      # Increment the valid cleaned sequences before applying day truncation 
      # time index.
      incrementer <- incrementer + 1
      
      ## This section truncates the peaceful (i.e. no conflict) sequences to 
      ## choices that are made before a certain threshold time for this day.
      
      # Isolate only decisions made by this device within this day's threshold time.
      val_choice <- peaceful_seq[which(peaceful_seq[, 2] <= thresh_time[a]), ]
      
      # If this device makes no decision before this day's threshold time...
      if (length(val_choice) == 0) {
        #...then mark it for removal.
        val_del_devs[counter4] <- f
        # Increment the peaceful truncated device index.
        counter4 <- counter4 + 1
        # There is no need to consider this device any further.
        next
      }
      # Otherwise, if this device as only one choice after applying the time 
      # threshold...
      else if (!is.matrix(val_choice)) {
        #...then ensure that this object is a matrix before proceeding.
        val_choices <- t(as.matrix(val_choice))
      }
      # Otherwise, if this device has more than one choice after applying the 
      # time threshold...
      else {
        #...then don't change anything.
        val_choices <- val_choice
      }
      
      # If one or more destinations have been removed by truncating at this 
      # day's threshold time...
      if (!(nrow(val_choices) == nrow(peaceful_seq))) {
        #...then the first destination visited after the threshold time needs to 
        # be included as it provides the next chosen destination for the final 
        # choice within said threshold time.
        valid_choices <- rbind(val_choices, peaceful_seq[(nrow(val_choices) + 1), ])
      }
      # Otherwise, if no destinations have been removed by truncating at this 
      # day's threshold time...
      else {
        #...then no changes need be made.
        valid_choices <- val_choices
      }
      
      # Add this chosen destination sequence to the list.
      trunc_seq[[index]] <- valid_choices
      # Increment the valid conflicted sequences before applying day truncation 
      # time index.
      index <- index + 1
    }
    # Otherwise, if this device only has either one recorded destination or 
    # only one recorded arrival measurement...
    else if (num_dests == 1 && num_detects == 1) {
      #...then this device is stationary, or is otherwise not useful for chosen 
      # destination sequences.
      idle_dev[counter6] <- f
      # Increment the devices with only one chosen destination after all other 
      # constraints have been applied counter.
      counter6 <- counter6 + 1
    }
    # Otherwise, if there is only one measurement from this device...
    else {
      #...then mark the device ID for removal.
      del_devs[counter] <- f
      # Increment the devices with only one measurement counter.
      counter <- counter + 1
    }
  }
  
  # Add devices with either only on destination or one arrival measurement to 
  # those with only one measurement.
  delet_dev <- c(idle_dev, del_devs)
  # Devices with more than one choice.
  orig_dev <- people[-delet_dev]
  # Devices with more than one choice and stay time constrained.
  val_dev <- people[-c(delet_dev, orig_del_devs)]
  # Devices with more than one choice that satisfy the above and day truncation.
  ct_dev <- people[-c(delet_dev, orig_del_devs, confl_trunc_del_devs)]
  # Devices with more than one choice that satisfy all of the above and have no 
  # conflicting choices.
  peace_dev <- people[-c(delet_dev, orig_del_devs, extra_del_devs)]
  # Collate all devices that need to be removed for some reason.
  full_del_devs <- c(delet_dev, orig_del_devs, val_del_devs, extra_del_devs)
  # Devices that satisfy all of the above and whose choice times are less than 
  # the threshold.
  trunc_dev <- people[-full_del_devs]
  # Add device IDs to the respective lists, for readability.
  names(confl_seq) <- val_dev
  names(confl_trunc_seq) <- ct_dev
  names(peace_seq) <- peace_dev
  names(trunc_seq) <- trunc_dev
  
  ## Now calculate summary statistics for the destination sequences after each 
  ## stage of the analysis process.  This includes: total number of devices 
  ## remaining, total number of choices remaining, average sequence length, and 
  ## total number of destinations visited.
  
  # Count the number of devices after each stage of the analysis process.
  num_val_dev <- length(val_dev)
  num_ct_dev <- length(ct_dev)
  peace_num_dev <- length(peace_dev)
  trunc_num_dev <- length(trunc_dev)
  # Count the number of choices made by each device after each stage of the 
  # analysis process.
  val_choices <- sapply(confl_seq, nrow)
  ct_choices <- sapply(confl_trunc_seq, nrow)
  peace_choices <- sapply(peace_seq, nrow)
  trunc_choices <- sapply(trunc_seq, nrow)
  # Calculate the total number of destinations visited after each stage of the 
  # analysis process.
  num_val_choice <- sum(val_choices)
  num_ct_choice <- sum(ct_choices)
  num_peace_choice <- sum(peace_choices)
  num_trunc_choice <- sum(trunc_choices)
  # Calculate the actual number of choices made after each stage of the analysis 
  # process.
  act_num_val <- num_val_choice - num_val_dev
  act_num_ct <- num_ct_choice - num_ct_dev
  act_num_peace <- num_peace_choice - peace_num_dev
  act_num_trunc <- num_trunc_choice - trunc_num_dev
  # Calculate the average chosen destination sequence length over all devices 
  # after each stage of the analysis process.
  av_val_seq_len <- mean(val_choices)
  av_ct_seq_len <- mean(ct_choices)
  av_peace_seq_len <- mean(peace_choices)
  av_trunc_seq_len <- mean(trunc_choices)
  
  ## Now write all versions of the destination sequences to files.
  
  # First, write some summary statistics for the devices which satisfy both the 
  # stay time and day truncation time constraints.
  write(paste0("Number of devices = ", num_ct_dev, ", Number of choices = ", 
               act_num_ct, ", average sequence length = ", av_ct_seq_len), 
        file = ct_ds_file)
  # Write some summary statistics for the devices which satisfy all constraints.
  write(paste0("Number of devices = ", peace_num_dev, ", Number of choices = ", 
               act_num_peace, ", average sequence length = ", av_peace_seq_len), 
        file = ds_file)
  # Write some summary statistics for the conflicted devices which satisfy all 
  # other constraints.
  write(paste0("Number of devices = ", trunc_num_dev, ", Number of choices = ", 
               act_num_trunc, ", average sequence length = ", av_trunc_seq_len), 
        file = trunc_ds_file)
  # Write some summary statistics for the conflicted devices which satisfy both the 
  # stay time and day truncation time constraints.
  write(paste0("Number of devices = ", num_val_dev, ", Number of choices = ", 
               act_num_val, ", average sequence length = ", av_val_seq_len), 
        file = confl_ds_file)
  
  # For each device with a conflicted chosen destination sequence...
  for (i in 1:length(confl_seq)) {
    #...extract the decision times for this device, ignoring the final entry as it 
    # is beyond the day time threshold.
    dec_times <- confl_seq[[i]][1:(nrow(confl_seq[[i]]) - 1), 2]
    # Extract the arrival times for this device, ignoring the first entry as it 
    # does not have a previous destination.
    arr_times <- confl_seq[[i]][2:nrow(confl_seq[[i]]), 1]
    # Extract the current destination sequence, ignoring the last entry as it 
    # has no corresponding chosen destination.
    curr_dest <- confl_seq[[i]][1:(nrow(confl_seq[[i]]) - 1), 4]
    # Extract the chosen destination sequence, ignoring the last entry as it 
    # has no corresponding current destination.
    chos_dest <- confl_seq[[i]][2:nrow(confl_seq[[i]]), 4]
    # First write the device ID on its own line.
    write(val_dev[i], file = confl_ds_file, append = T)
    # Write the device's decision times on the next line.
    write(paste(dec_times, collapse = ","), file = confl_ds_file, append = T)
    # Write the device's arrival times on the next line.
    write(paste(arr_times, collapse = ","), file = confl_ds_file, append = T)
    # Write the device's current destination sequence on the next line.
    write(paste(curr_dest, collapse = ","), file = confl_ds_file, append = T)
    # Write the device's chosen destination sequence on the next line.
    write(paste(chos_dest, collapse = ","), file = confl_ds_file, append = T)
  }
  
  # For each device with a conflicted truncated chosen destination sequence...
  for (g in 1:length(confl_trunc_seq)) {
    #...extract the decision times for this device, ignoring the final entry as it 
    # is beyond the day time threshold.
    dec_times <- confl_trunc_seq[[g]][1:(nrow(confl_trunc_seq[[g]]) - 1), 2]
    # Extract the arrival times for this device, ignoring the first entry as it 
    # does not have a previous destination.
    arr_times <- confl_trunc_seq[[g]][2:nrow(confl_trunc_seq[[g]]), 1]
    # Extract the current destination sequence, ignoring the last entry as it 
    # has no corresponding chosen destination.
    curr_dest <- confl_trunc_seq[[g]][1:(nrow(confl_trunc_seq[[g]]) - 1), 4]
    # Extract the chosen destination sequence, ignoring the last entry as it 
    # has no corresponding current destination.
    chos_dest <- confl_trunc_seq[[g]][2:nrow(confl_trunc_seq[[g]]), 4]
    # First write the device ID on its own line.
    write(ct_dev[g], file = ct_ds_file, append = T)
    # Write the device's decision times on the next line.
    write(paste(dec_times, collapse = ","), file = ct_ds_file, append = T)
    # Write the device's arrival times on the next line.
    write(paste(arr_times, collapse = ","), file = ct_ds_file, append = T)
    # Write the device's current destination sequence on the next line.
    write(paste(curr_dest, collapse = ","), file = ct_ds_file, append = T)
    # Write the device's chosen destination sequence on the next line.
    write(paste(chos_dest, collapse = ","), file = ct_ds_file, append = T)
  }
  
  # For each device with a cleaned truncated chosen destination sequence...
  for (d in 1:length(peace_seq)) {
    #...extract the decision times for this device, ignoring the final entry as it 
    # is beyond the day time threshold.
    dec_times <- peace_seq[[d]][1:(nrow(peace_seq[[d]]) - 1), 2]
    # Extract the arrival times for this device, ignoring the first entry as it 
    # does not have a previous destination.
    arr_times <- peace_seq[[d]][2:nrow(peace_seq[[d]]), 1]
    # Extract the current destination sequence, ignoring the last entry as it 
    # has no corresponding chosen destination.
    curr_dest <- peace_seq[[d]][1:(nrow(peace_seq[[d]]) - 1), 4]
    # Extract the chosen destination sequence, ignoring the last entry as it 
    # has no corresponding current destination.
    chos_dest <- peace_seq[[d]][2:nrow(peace_seq[[d]]), 4]
    # First write the device ID on its own line.
    write(peace_dev[d], file = ds_file, append = T)
    # Write the device's decision times on the next line.
    write(paste(dec_times, collapse = ","), file = ds_file, append = T)
    # Write the device's arrival times on the next line.
    write(paste(arr_times, collapse = ","), file = ds_file, append = T)
    # Write the device's current destination sequence on the next line.
    write(paste(curr_dest, collapse = ","), file = ds_file, append = T)
    # Write the device's chosen destination sequence on the next line.
    write(paste(chos_dest, collapse = ","), file = ds_file, append = T)
  }
  
  # For each device with a cleaned chosen destination sequence...
  for (e in 1:length(trunc_seq)) {
    #...extract the decision times for this device, ignoring the final entry as it 
    # is beyond the day time threshold.
    dec_times <- trunc_seq[[e]][1:(nrow(trunc_seq[[e]]) - 1), 2]
    # Extract the arrival times for this device, ignoring the first entry as it 
    # does not have a previous destination.
    arr_times <- trunc_seq[[e]][2:nrow(trunc_seq[[e]]), 1]
    # Extract the current destination sequence, ignoring the last entry as it 
    # has no corresponding chosen destination.
    curr_dest <- trunc_seq[[e]][1:(nrow(trunc_seq[[e]]) - 1), 4]
    # Extract the chosen destination sequence, ignoring the last entry as it 
    # has no corresponding current destination.
    chos_dest <- trunc_seq[[e]][2:nrow(trunc_seq[[e]]), 4]
    # First write the device ID on its own line.
    write(trunc_dev[e], file = trunc_ds_file, append = T)
    # Write the device's decision times on the next line.
    write(paste(dec_times, collapse = ","), file = trunc_ds_file, append = T)
    # Write the device's arrival times on the next line.
    write(paste(arr_times, collapse = ","), file = trunc_ds_file, append = T)
    # Write the device's current destination sequence on the next line.
    write(paste(curr_dest, collapse = ","), file = trunc_ds_file, append = T)
    # Write the device's chosen destination sequence on the next line.
    write(paste(chos_dest, collapse = ","), file = trunc_ds_file, append = T)
  }
  
  ## Now record which choices are part of a conflict.
  
  # Give each choice after stay time and day truncation an ID.
  choice_index <- seq(1, act_num_ct)
  # Identify the choice which are part of a conflict.
  conflict_choices <- choice_index[confl_dec]
  # Write these choices to an output file.
  write.table(conflict_choices, file = paste0(all_days[a], "_conflict_choices.txt"), 
              sep = ",", row.names = F, col.names = F)
}
