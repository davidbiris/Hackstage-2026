### This script extracts occupancies from each destination by counting how many 
### devices are present at each detector at each observed time. Further details 
### can be found in Section 3.1.1 in the accompanying paper. 
### Interpolates occupancies so that every destination has an occupancy value 
### for each measurement time.  
### Generates normalised occupancies by dividing the occupancies of each 
### destination by the maximum observed occupancy for said destination.
### Smoothes observed occupancies over time using a rolling average.
 
### Requires processed data files generated from data_explore.R.

rm(list = ls()) # Clear variables from global environment before proceeding.

# Need this package for rollmean function.
if (!require("zoo")) { 
  install.packages("zoo", dep = T)
}

occ_calculator <- function(file) {
  ### Function for calculating the occupancy of a detector on a given day from 
  ### the Bonné data over time.
  
  ### Requires the following input:
  ### 1. Name of data file that has been processed by data_explore.R.  Processed 
  ### files are assumed to be in the current working directory and are assumed 
  ### to have the following format for each measurement: Time / s, Device 
  ### presence, Device ID, Detector ID
  
  ### Outputs a nx2 matrix, where n is the number of measurements for this 
  ### detector on this day.  Column 1 gives the time in seconds, column 2 gives 
  ### the number of unique devices recorded as present by the detector at each time.
  
  # First, read in the data from the file.  Assumes that column names are present 
  # and values separated by commas.
  data <- read.table(file = file, header = T, sep = ",")
  # Isolate the measurement times.
  times <- as.numeric(data[, 1])
  # Find the unique times (some times have multiple measurements, which should 
  # not count towards occupancy).
  uniq_times <- unique(times)
  # Sort the unique times into chronological order.
  chron_times <- sort(uniq_times)
  # Initialise a numeric vector to store occupancies at each unique time.
  occ <- rep.int(0, times = length(chron_times))
  # Extract the unique devices detected over the course of this day.
  people <- sort(unique(as.numeric(data[, 3])))
  
  ## First, we need to extract the start and end times that a device is 
  ## detected by a detector from the presence measurements.  A device is 
  ## registered as present between the time an "I" for this device is recorded 
  ## and the time that a corresponding "O" is recorded.
  
  # For each device...
  for (f in 1:length(people)) {
    #...find the entries in the data which correspond to this device.
    entry_inds <- which(as.numeric(data[, 3]) == people[f])
    # Extract the data for this device.
    entries <- data[entry_inds, ]
    
    # If the device has at least two measurements associated with it or the one 
    # measurement is an appearance at the destination, then proceed with start 
    # and end time extraction.  This means that we exclude devices which are 
    # either recorded at one destination throughout data collection or disappear 
    # from one destination without a corresponding appearance measurement...
    if (length(entry_inds) > 1 || entries[1, 2] == "I") {
      #...extract the measurement times.
      ts <- entries[, 1]
      # Detection status (either "I" or "O").
      detection <- entries[, 2]
      # Find the instances where a device arrives at the destination.
      starts <- which(detection == "I")
      
      # If this device is never recorded as arriving at this destination...
      if (length(starts) == 0) {
        #...then skip this destination.
        next
      }
      
      # For each appearance of this device at this destination...
      for (h in 1:length(starts)) {
        #...if only appearances are recorded...
        if (starts[h] == nrow(entries)) {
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
        
        ## Now infer the occupancy at this detector due to this device by adding 
        ## one to all measured times between the start and end times.
        
        # Find the measurement times greater than or equal to the start time.
        occ_t_ind1 <- which(chron_times >= start_time)
        # Also find the measurement times less than the end time.
        occ_t_ind2 <- which(chron_times < end_time)
        # Select the times which satisfy both of the above constraints.
        occ_t_inds <- occ_t_ind1[occ_t_ind1 %in% occ_t_ind2]
        # Add 1 to these entries in the occupancy vector.
        occ[occ_t_inds] <- occ[occ_t_inds] + 1
      }
    }
  }
  
  # Return a matrix of the ordered measurement times with their corresponding 
  # total detector occupancies over all devices.
  return(cbind(chron_times, occ))
}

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

## Extract all festival days from directory structure.

# Set current working directory to parent directory containing all data.
setwd("insertfilepathhere/Published_Data/Raw") # Edit as needed.
# List each day available.
all_days <- list.dirs(recursive = F, full.names = F)
# Convert directory names into more human-friendly versions.
day_strings <- c("Day 1", "Day 2", "Day 3", "Day -1")

# Create a matrix to hold the maximum recorded occupancy for each destination 
# over each day.
max_occ <- matrix(nrow = length(all_days), ncol = length(destinations))

# Are we calculating the occupancies or reading them from prepared files?
calc <- F
# Are we calculating smoothed occupancies using rolling averages?
calc2 <- T

# If we are calculating occupancies afresh...
if (calc) {
  #...then only one smoothing window width is permitted.
  av_int <- 5400
} else { # Otherwise, if occupancies do not need to be re-calculated...
  #...then multiple smoothing window widths can be used.
  av_int <- c(1800, 3600, 5400, 7200, 9000, 10800)
}

# For each collection day...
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
  # Extract the names of all the detectors with at least one measurement.
  fil_nam <- sapply(dat_fil_name, "[", 1)
  # Find any processed files for detectors which are not destinations.
  imposter <- fil_nam %in% not_dests
  # Remove non-destinations from the detector names vector.  Should now include 
  # only destinations with at least one measurement.
  red_fil_nam <- fil_nam[!imposter]
  # Initialise lists for storing the occupancies (normalised and un-normalised) 
  # for each valid destinations during this day.
  dest_occs <- list()
  norm_occs <- list()
  # Initialise a structure for storing occupancies from all valid destinations 
  # during this day.
  all_dest_occs <- NULL
  # Valid destination index.
  ind <- 1
  
  # For each detector...
  for (b in 1:length(dat_file)) {
    #...if the detector is at a thoroughfare...
    if (imposter[b]) {
      #...do not include it in the destination data. Note: this ensures that 
      # everything in the succeeding for loop only occurs for destinations.
      next
    }
    # Some destinations for some days are missing, so we need to find the 
    # correct column in these matrices to place the values.
    colnum <- which(destinations == red_fil_nam[ind])
    
    # If we are calculating occupancies...
    if (calc) {
      #...then calculate the occupancies.
      dest_out <- occ_calculator(file = dat_file[b])
      # Extract the chronologically ordered times and occupancies.
      chron_times <- dest_out[, 1]
      occ <- dest_out[, 2]
      # Provide column names for the occ_calculator output...
      colnames(dest_out) <- c("Time / s", "Occupancy")
      #...before writing it to an output file.
      write.table(dest_out, file = paste0(fil_nam[b], "_occupancy.txt"), 
                  row.names = F, sep = ",")
      
      ## The maximum occupancy observed by the detector is used to normalise the 
      ## occupancies of this detector.
      
      # Remember that some destinations may be missing on this day.
      max_occ[a, colnum] <- max(occ)
      # Normalise the occupancies between 0 and 1 for later model calibration.
      norm_occ <- occ / max(occ)
      # Combine normalised occupancies with their corresponding measurement times.
      norm_occ_out <- cbind(chron_times, norm_occ)
      # Provide column names for this matrix...
      colnames(norm_occ_out) <- c("Time / s", "Normalised Occupancy")
      # Write the normalised occupancies to an output file.
      write.table(norm_occ_out, file = paste0(fil_nam[b], "_normalised_occupancy.txt"), 
                  sep = ",", row.names = F)
    }
    # Otherwise, if we are not calculating occupancies afresh...
    else {
      #...then read in the occupancy time series from the file.
      norm_occ_out <- read.table(file = paste0(fil_nam[b], "_normalised_occupancy.txt"), 
                             sep = ",", header = T)
      dest_out <- read.table(file = paste0(fil_nam[b], "_occupancy.txt"), 
                             sep = ",", header = T) 
      # Extract the chronologically ordered times and occupancies.
      chron_times <- norm_occ_out[, 1]
      occ <- dest_out[, 2]
      norm_occ <- norm_occ_out[, 2]
    }
    
    # For subsequent plots, rescale the times to start from zero.
    rel_times <- chron_times - min(chron_times)
    
    ## Now that we have the occupancies and start and end times for each 
    ## destination for this day, let's plot the occupancy time series.
    
    # First, in order to show human times on the x-axis, the x-axis must be 
    # specified separately from the plot function.  This variable helps define 
    # where the tick marks for the x-axis should be.
    sep <- 10000
    
    # If this is the main destination on the first day...
    if (a == 1 && fil_nam[b] == "Main") {
      #...then the separation between tick marks must be smaller.
      sep <- 5000
    }
    
    # Vector specifying where ticks are drawn on the custom x-axis.
    ticks <- seq(signif(min(chron_times), digits = 6), 
                 signif(max(chron_times), digits = 6), by = sep)
    # Full date-time human format for tick labels.
    t_labs <- as.POSIXlt(ticks, origin = "1970-01-01", tz = "Europe/Brussels")
    # Only times needed for tick labels.
    t_labels <- format(t_labs, format = "%H:%M:%S")
    
    # Set graphical parameters.
    par("mar" = c(5, 4, 4, 2), las = 0)
    #png(filename = paste0("num_dev_t_series_", fil_nam[b], "_", all_days[a], ".png"), 
     #   width = 600, height = 600)
    # Plot occupancy time for this destination with relative time on the x-axis.
    #plot(rel_times, occ, type = "l", xlab = "Time / s", ylab = "Occupancy", 
     #    main = paste(fil_nam[b], "occupancy over", day_strings[a]))
    # Plot occupancy time series for this destination using human times as 
    # x-axis labels.
    plot(chron_times, occ, type = "l", xlab = "Time", ylab = "Occupancy", xaxt = "n",
         main = paste(fil_nam[b], "occupancy over", day_strings[a]))
    # Create custom x-axis.
    axis(side = 1, at = ticks, labels = t_labels)
    #dev.off()
    # Write plot to PDF file.
    dev.copy2pdf(file = paste0("num_dev_t_series_", fil_nam[b], "_", all_days[a], 
                                ".pdf"))
    
    # Collate occupancies for all destinations for this day into the list.
    dest_occs[[colnum]] <- dest_out
    # Collate normalised occupancies for all destinations for this day into the list.
    norm_occs[[colnum]] <- norm_occ_out
    
    # If the matrix for all destination occupancies for this day is absent...
    if (is.null(all_dest_occs)) {
      #...specify it as the output for this destination.
      all_dest_occs <- dest_out
    }
    # Otherwise, if the matrix for all destination occupancies for this day exists...
    else {
      #...append the occupancies for this destination to it.
      all_dest_occs <- rbind(all_dest_occs, dest_out)
    }
    # Increment the present destination index.
    ind <- ind + 1
  }
  
  # Add names to all destination occupancy structures for readability.
  names(dest_occs) <- destinations
  colnames(all_dest_occs) <- c("Time / s", "Occupancy")
  
  ## Now plot the occupancy time series for all destinations on one graph.
  
  # Extract all measurement times from all destinations on this day.
  all_ts <- all_dest_occs[, 1]
  # Find the extremal times for plotting.
  t_lims <- c(min(all_ts), max(all_ts))
  # If you want to plot relative times rather than absolute times, then rescale 
  # the times so that they start from zero.
  rel_t_lims <- t_lims - t_lims[1]
  # Find the maximum occupancy observed by any destination on this day for plotting.
  ymax <- max(all_dest_occs[, 2])
  # Vector specifying where ticks are drawn on the custom x-axis.
  Ticks <- seq(signif(t_lims[1], digits = 6), signif(t_lims[2], digits = 6), by = sep)
  # Full date-time human format for tick labels.
  T_labs <- as.POSIXlt(Ticks, origin = "1970-01-01", tz = "Europe/Brussels")
  # Only times needed for tick labels.
  T_labels <- format(T_labs, format = "%H:%M:%S")
  
  # Set graphical parameters.
  par("mar" = c(5, 4, 4, 9), las = 0)
  # Set the width of the rectangle showing the duration used in the accompanying paper.
  x <- sapply(dest_occs, length)
  # Text for legend.
  leg <- names(dest_occs)[which(x != 0)]
  #png(filename = paste0("dest_num_dev_t_series_", all_days[a], ".png"), 
   #   width = 600, height = 600)
  # Plot occupancy time for all destinations with relative time on the x-axis.
  #plot(1, type = "n", xlab = "Time / s", ylab = "Occupancy", ylim = c(0, ymax), 
   #    xlim = rel_t_lims,
    #   main = paste("Occupancy for all destinations on", day_strings[a]))
  # Plot occupancy time series for all destinations using human times as 
  # x-axis labels.
  plot(1, type = "n", xlab = "Time / HH:MM:SS", ylab = "Occupancy", ylim = c(0, ymax), 
       xlim = t_lims, xaxt = "n",
       main = paste("Occupancy for all destinations on", day_strings[a]))
  # Create custom x-axis.
  axis(side = 1, at = Ticks, labels = T_labels)
  
  # For each destination...
  for (c in 1:length(dest_occs)) {
    #...if this destination is missing...
    if (is.null(dest_occs[[c]])) {
      #...then skip it.
      next
    }
    #...plot the occupancy time series as a coloured line graph.
    lines((dest_occs[[c]][, 1]), dest_occs[[c]][, 2], col = hues[c])
  }
  
  # For the plots of Day 2...
  if (a == 2) {
    #...add a translucent red rectangle to the graph showing the duration used 
    # in the accompanying paper (Section 3.1.1).
    chroma <- col2rgb(col = hues[c + 1], alpha = T)
    tint <- rgb((chroma[1] / 255), (chroma[2] / 255), (chroma[3] / 255), alpha = 0.5)
    polygon(x = c(0, 0, 1345210571, 1345210571), y = c((-0.04*ymax), (1.04*ymax), 
                                                       -(0.04*ymax), (1.04*ymax)), 
            border = tint, col = tint)
  }
  
  # Add a legend to the right margin.
  legend("topright", legend = leg, col = hues[1:c], 
         lty = rep.int(1, times = c), inset = c(-0.25, 0), xpd = T)
  #dev.off()
  # Write plot to PDF file.
  dev.copy2pdf(file = paste0("dest_num_dev_t_series_", all_days[a], ".pdf"))
  
  ## Now to calculate the total occupancy time series over all destinations on 
  ## this day, currently, this is only for interest's sake.  This is also the 
  ## part where the occupancies for all destinations on this day exist for every 
  ## measured timestamp for this day for subsequent calibration.
  
  # If we are calculating total occupancies...
  if (calc) {
    #...collate the occupancies for all destinations and standardise the 
    # measurement times so that every destination has a value for every unique 
    # measurement time recorded on this day.  This is for the un-normalised 
    # occupancies so that they can be totalled up and plotted later.
    full_vals <- missing_quant_filler(all_times = all_ts, all_data = dest_occs)
    # Extract the vector of all unique measurement times for this day.
    all_chron_times <- full_vals[[2]]
    # Extract the matrix containing the occupancy for each destination and 
    # measurement time for this day.
    pred_ts <- full_vals[[1]]
    # Combine these things into one matrix.
    all_occ <- cbind(all_chron_times, pred_ts)
    # Add column names for readability.
    colnames(all_occ) <- c("Time / s", destinations)
    
    # Write these collated occupancies to an output file.
    write.table(all_occ, file = paste0("all_occ_", all_days[a], ".txt"), 
                sep = ",", row.names = F)
    # Collate the normalised occupancies for all destinations and standardise the 
    # measurement times so that every destination has a value for every unique 
    # measurement time recorded on this day.  This is for the normalised occupancies.
    full_norm_vals <- missing_quant_filler(all_times = all_ts, all_data = norm_occs)
    # Extract the matrix of standardised normalised occupancies.
    norm_ts <- full_norm_vals[[1]]
    # Combine the measurement times with these normalised occupancies.
    all_norm_occ <- cbind(all_chron_times, norm_ts)
    # Add column names for readability.
    colnames(all_norm_occ) <- c("Time / s", destinations)
    # Write these collated normalised occupancies to an output file.
    write.table(all_norm_occ, file = paste0("all_norm_occ_", all_days[a], ".txt"), 
                sep = ",", row.names = F)
    # Calculate the total occupancy time series for this day over all destinations, 
    # ignoring missing values due to detector finishing early.
    tot_occ <- rowSums(pred_ts, na.rm = T)
    # Collate total occupancy with measurement times.
    tot_occ_out <- cbind(all_chron_times, tot_occ)
    # Add column names for readability.
    colnames(tot_occ_out) <- c("Time / s", "Total occupancy")
    # Write total occupancies to an output file.
    write.table(tot_occ_out, file = paste0("tot_occ_", all_days[a], ".txt"), 
                sep = ",", row.names = F)
    
    # If smoothed occupancies are to be calculated...
    if (calc2) {
      #...find the earliest and latest measurement times.
      first_time <- all_chron_times[1]
      last_time <- all_chron_times[length(all_chron_times)]
      
      ## To iron out the peaks in occupancy time series, calculate the rolling 
      ## average occupancy over a given time window.  The window is chosen such 
      ## that variable occupancy is smoothed while general trends are preserved.  
      ## To ensure that there are still occupancy values for every measurement 
      ## time, if the number of data points left in the structure is less than 
      ## the window width, then the average over the reduced window is calculated.
      
      # Initialise the matrix to store smoothed occupancies.
      t_av_occ1 <- matrix(nrow = nrow(pred_ts), ncol = ncol(pred_ts))

      # For each destination...
      for (j in 1:ncol(pred_ts)) {
        #...if the destination detector has no measurements...
        if (all(is.na(pred_ts[, j]))) {
          #...then ignore it.
          next
        }

        # Calculate the rolling average occupancy.
        t_av_occ1[, j] <- rollmean(pred_ts[, j], k = av_int, fill = NA, 
                                   align = "left")
      }
      
      # Combine measurement times with smoothed occupancies.
      output <- cbind(all_chron_times, t_av_occ1)
      # Add column names for readability.
      colnames(output) <- c("Time / s", destinations)
      # Write smoothed occupancies to file.
      write.table(output, file = paste0("roll_av_occ_", all_days[a], ".txt"), 
                  sep = ",", row.names = F)
      
      ##########################################################################
      ## This code normalises the occupancy for each destination separately by 
      ## their own maximum observed occupancy.
      
      # Initialise the matrix to store the normalised smoothed occupancies.
      av_norm_occ <- matrix(nrow = nrow(t_av_occ1), ncol = ncol(t_av_occ1))
      
      # For each destination...
      for (l in 1:ncol(av_norm_occ)) {
        #...if the destination detector has no measurements...
        if (all(is.na(t_av_occ1[, l]))) {
          #...then ignore it.
          next
        }
        
        # Find the maximum observed occupancy for this destination...
        av_max_occ <- max(t_av_occ1[, l], na.rm = T)
        #...and normalise it.
        av_norm_occ[, l] <- t_av_occ1[, l] / av_max_occ
      }

      # Collate normalised occupancies with measurement times.
      norm_av_out <- cbind(all_chron_times, av_norm_occ)
      # Add column names for readability.
      colnames(norm_av_out) <- c("Time / s", destinations)
      # Write normalised smoothed occupancies to file.
      write.table(norm_av_out, file = paste0("norm_roll_av_occ_", all_days[a], ".txt"), 
                  sep = ",", row.names = F)

      ## Now plot the smoothed occupancies for every destination on this day on 
      ## one graph.
      
      # Initialise vectors to hold the legend labels and the colours of each line.  
      # The colours of each line are kept consistent throughout all plots made 
      # by this script.
      leg_text <- character()
      pigments <- character()
      # Available destination index.
      index <- 1
      # Set plot parameters.
      par("mar" = c(5, 4, 4, 9), las = 0)
      # Create a line plot of smoothed occupancies of all available destinations.
      plot(1, type = "n", xlim = c(first_time, last_time), ylim = c(0, max(t_av_occ1, na.rm = T)), 
           xlab = "Time / HH:MM:SS", ylab = "Average occupancy", 
           main = paste("Rolling average occupancy for all destinations on", 
                        day_strings[a], "\nwith window size =", av_int, "data points"))
      
      # For each destination...
      for (i in 1:ncol(t_av_occ1)) {
        #...if the destination detector has no measurements...
        if (all(is.na(t_av_occ1[, i]))) {
          #...then ignore it.
          next
        }
        # Draw the line.
        lines(all_chron_times, t_av_occ1[, i], col = hues[i])
        # Add the destination name and colour used to the respective vectors.
        leg_text[index] <- destinations[i]
        pigments[index] <- hues[i]
        # Increment the available destination index.
        index <- index + 1
      }
      # Create the legend to the right of the main plot.
      legend("topright", legend = leg_text, col = pigments, inset = c(-0.25, 0),
             lty = rep.int(1, times = length(pigments)), xpd = T)
      # Write plot to PDF file.
      dev.copy2pdf(file = paste0("roll_av_occ_", all_days[a], ".pdf"))
    }
  }
  # Otherwise, if we are not calculating total occupancies...
  else {
    #...read in the total occupancies from the corresponding file.
    tot_occ_data <- read.table(file = paste0("tot_occ_", all_days[a], ".txt"), 
                          sep = ",", header = T)
    # Read in the occupancies from the corresponding file.
    all_occ_data <- read.table(file = paste0("all_occ_", all_days[a], ".txt"), 
                               sep = ",", header = T)
    # Extract the measurement times, occupancies, total occupancies, and 
    # earliest and latest measurement times..
    all_chron_times <- as.numeric(tot_occ_data[, 1])
    pred_ts <- all_occ_data[, 2:ncol(all_occ_data)]
    tot_occ <- as.numeric(tot_occ_data[, 2])
    first_time <- all_chron_times[1]
    last_time <- all_chron_times[length(all_chron_times)]
    
    # If smoothed occupancies are to be calculated...
    if (calc2) {
      ## To iron out the peaks in occupancy time series, calculate the rolling 
      ## average occupancy over a given time window.  The window is chosen such 
      ## that variable occupancy is smoothed while general trends are preserved.  
      ## To ensure that there are still occupancy values for every measurement 
      ## time, if the number of data points left in the structure is less than 
      ## the window width, then the average over the reduced window is calculated.
      
      # Initialise the matrix to store smoothed occupancies.
      t_av_occ1 <- matrix(nrow = nrow(pred_ts), ncol = ncol(pred_ts))
      # Initialise a list of matrices to hold the smoothed occupancies with 
      # different averaging window widths for this day.
      # WARNING! The length of this list is hard-coded to match the length of av_int.
      t_av_occ <- list(t_av_occ1, t_av_occ1, t_av_occ1, t_av_occ1, t_av_occ1, t_av_occ1)
      
      # For each destination...
      for (j in 1:ncol(pred_ts)) {
        #...if the destination detector has no measurements...
        if (all(is.na(pred_ts[, j]))) {
          #...then ignore it.
          next
        }
        
        # For each average window width...
        for (k in 1:length(av_int)) {
          #...calculate the smoothed occupancy for this destination.
          t_av_occ[[k]][, j] <- rollmean(pred_ts[, j], k = av_int[k], fill = NA, 
                                         align = "left")
        }

      }
      
      # Identify items in the list by the smoothing window width.
      names(t_av_occ) <- av_int
      
      # For each average window width...
      for (m in 1:length(t_av_occ)) {
        #...combine measurement times with smoothed occupancies.
        output <- cbind(all_chron_times, t_av_occ[[m]])
        # Add column names for readability.
        colnames(output) <- c("Time / s", destinations)
        # Write moothed occupancies to file.
        write.table(output, file = paste0("roll_av_occ_win=", av_int[m], "_", 
                                          all_days[a], ".txt"), 
                    sep = ",", row.names = F)
      }
      
      ##########################################################################
      ## This code normalises the occupancy for each destination separately by 
      ## their own maximum observed occupancy.
      
      # Initialise a matrix to hold the normalised occupancies for each 
      # available destination.
      av_norm_occ <- matrix(nrow = nrow(t_av_occ[[1]]), ncol = ncol(t_av_occ[[1]]))
      # Initialise a list of matrices to hold the smoothed occupancies with 
      # different averaging window widths for this day.
      # WARNING! The length of this list is hard-coded to match the length of av_int.
      ano <- list(av_norm_occ, av_norm_occ, av_norm_occ, av_norm_occ, av_norm_occ, 
                  av_norm_occ)
      
      # For each averaging window width...
      for (n in 1:length(ano)) {
        #...for each destination...
        for (l in 1:ncol(av_norm_occ)) {
          #...if the destination has no measurements...
          if (all(is.na(t_av_occ[[n]][, l]))) {
            #...ignore it.
            next
          }
          # Find the maximum observed occupancy for this destination...
          av_max_occ <- max(t_av_occ[[n]][, l], na.rm = T)
          #...and divide all occupancies by it.
          ano[[n]][, l] <- t_av_occ[[n]][, l] / av_max_occ
        }
        
        # Combine normalised smoothed occupancies with measurement times.
        norm_av_out <- cbind(all_chron_times, ano[[n]])
        # Add column names for readability.
        colnames(norm_av_out) <- c("Time / s", destinations)
        # Write smoothed normalised occupancies to file.
        write.table(norm_av_out, file = paste0("norm_roll_av_occ_win=", av_int[n], 
                                               "_", all_days[a], ".txt"), 
                    sep = ",", row.names = F)
      }
      
      ## Now plot the normalised smoothed occupancies for all available 
      ## destinations of this day for each average window width.
      
      # Set graphical parameters.
      par("mar" = c(5, 4, 4, 9), las = 0)
      
      # For each average window width...
      for (o in 1:length(av_int)) {
        #...first find the destinations with no measurements (the first and last 
        # 'window width' measurements in the time series)...
        na_mat <- is.na(t_av_occ[[o]])
        na_rows <- which(na_mat)
        #...and remove these times from the series.
        all_ts <- all_chron_times[1:(na_rows[1] - 1)]
        # Find the extremal times for plotting.
        t_lims <- c(min(all_ts), max(all_ts))
        # Vector specifying where ticks are drawn on the custom x-axis.
        Ticks <- seq(signif(t_lims[1], digits = 6), signif(t_lims[2], digits = 6), by = sep)
        # Full date-time human format for tick labels.
        T_labs <- as.POSIXlt(Ticks, origin = "1970-01-01", tz = "Europe/Brussels")
        # Only times needed for tick labels.
        T_labels <- format(T_labs, format = "%H:%M:%S")
        # Plot line graph of smoothed normalised occupancies over all 
        # available destinations for this window width.
        plot(1, type = "n", xlim = c(all_ts[1], all_ts[length(all_ts)]), xaxt = "n",
             ylim = c(0, max(t_av_occ[[o]], na.rm = T)), 
             xlab = "Time / HH:MM:SS", ylab = "Average occupancy", 
             main = paste("Rolling average occupancy for all destinations on", 
                          day_strings[a], "\nwith window size =", av_int[o], "data points"))
        # Create custom x-axis.
        axis(side = 1, at = Ticks, labels = T_labels)
        # Initialise vectors to hold the legend labels and the colours of each line.  
        # The colours of each line are kept consistent throughout all plots made 
        # by this script.
        leg_text <- character()
        pigments <- character()
        # Available destination index.
        index <- 1
        
        # For each destination...
        for (i in 1:ncol(t_av_occ[[o]])) {
          #...if the destination has no measurements...
          if (all(is.na(t_av_occ[[o]][, i]))) {
            #...then ignore it.
            next
          }
          # Draw the line of smoothed occupancies for this destination.
          lines(all_chron_times, t_av_occ[[o]][, i], col = hues[i])
          # Add the destination name and colour used to the respective vectors.
          leg_text[index] <- destinations[i]
          pigments[index] <- hues[i]
          # Increment the available destination index.
          index <- index + 1
        }
        
        # For the plots of Day 2...
        if (a == 2) {
          #...add a translucent red rectangle to the graph showing the duration 
          # used in the accompanying paper (Section 3.1.1).
          chroma <- col2rgb(col = hues[c + 1], alpha = T)
          tint <- rgb((chroma[1] / 255), (chroma[2] / 255), (chroma[3] / 255), alpha = 0.5)
          polygon(x = c(0, 0, 1345210571, 1345210571), y = c((-0.04*ymax), (1.04*ymax), 
                                                             -(0.04*ymax), (1.04*ymax)), 
                  border = tint, col = tint)
        }
        
        # Add a legend to the right margin.
        legend("topright", legend = leg_text, col = pigments, inset = c(-0.25, 0),
               lty = rep.int(1, times = length(pigments)), xpd = T)
        # Write plot to a PDF file.
        dev.copy2pdf(file = paste0("roll_av_occ_win=", av_int[o], "_", all_days[a], ".pdf"))
      }
    }
  }
  
  ## Now to plot the total occupancies.
  
  # Vector specifying where ticks are drawn on the custom x-axis.
  TICKS <- seq(signif(min(all_chron_times), digits = 6), 
               signif(max(all_chron_times), digits = 6), by = 10000)
  # Full date-time human format for tick labels.
  T_LABS <- as.POSIXlt(TICKS, origin = "1970-01-01", tz = "Europe/Brussels")
  # Only times needed for tick labels.
  T_LABELS <- format(T_LABS, format = "%H:%M:%S")
  # Set graphical parameters.
  par("mar" = c(5, 4, 4, 2))
  # Plot total occupancy time series over all destinations for this day using 
  # human times as x-axis labels.
  plot(all_chron_times, tot_occ, type = "l", xaxt = "n",
       xlab = "Time / s", ylab = "Occupancy", 
       main = paste("Total occupancy over all destinations for", day_strings[a]))
  # Create custom x-axis.
  axis(1, at = TICKS, labels = T_LABELS)
  # Write plot to PDF file.
  dev.copy2pdf(file = paste0(all_days[a], "_all_dest_occ.pdf"))
}

# If the occupancies have been freshly calculated...
if (calc) {
  #...set current working directory to parent directory containing all data.
  setwd("insertfilepathhere/Published_Data") # Edit as needed.
  # Add row names and column names for readability.
  row.names(max_occ) <- day_strings
  colnames(max_occ) <- destinations
  # Find the maximum observed occupancies for each day and for each destination 
  # over each day.
  dest_max_occ <- apply(max_occ, 2, FUN = max, na.rm = T)
  # Write these to output files.
  write.table(max_occ, file = "max_occs.txt", sep = ",")
  write.table(dest_max_occ, file = "dest_max_occs.txt", sep = ",", col.names = F)
}