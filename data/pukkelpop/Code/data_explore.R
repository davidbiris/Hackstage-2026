### This script uses Bonné's data used in the case study described in Section 3 
### of the accompanying paper.  It generates processed data files from the 
### raw data, if needed.  Regardless, will produce graphs of the total number of 
### devices and data points for each detector and day.

### This is the first script that needs to be run.

### Requires the data provided in the 'Raw' folder of the repository.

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
# List the names of all files in this directory.
all_files <- list.files()
# Select only the raw data files from this list.
desired_files <- grep(pattern = "anon", all_files, value = T)
# Split the names by '-' to separate information.
name_split <- strsplit(desired_files, split = "-")
# Detector names are the first part.
detectors <- sapply(name_split, "[", 1)
# Remove detectors at thoroughfares.
destinations <- detectors[-seq(5, 10)]
# State detectors at thoroughfares.
not_dests <- detectors[seq(5, 10)]

## Now process the raw data, if necessary, processing only data from destination 
## detectors.

# Initialise list to hold data from each destination for each day.
dest <- list()
# Initialise list to hold data from each detector for each day.
detects <- list()
# Set current working directory to parent directory containing all data.
setwd("insertfilepathhere/Published_Data/Raw") # Edit as needed.
# List each day available.
all_days <- list.dirs(recursive = F, full.names = F)
# Convert directory names into more human-friendly versions.
day_strings <- c("Day 1", "Day 2", "Day 3", "Day -1")
# List to contain data from all detectors over all days.
days <- list()

# Initialise a matrix containing the number of unique devices detected at each 
# detector over each day.
num_peop_det <- matrix(0, nrow = length(all_days), ncol = length(detectors))
# Initialise a vector for the total number of unique devices detected over all 
# detectors for each day.
num_dev <- numeric()
# Initialise a matrix containing the number of data points recorded by each 
# detector over each day.
num_dat <- matrix(0, nrow = length(all_days), ncol = length(detectors))
# Initialise a vector for the median detection duration over all detectors for 
# each day.
med_dur <- numeric()
# Initialise matrices to hold the first and last times detected by each detector 
# on each day. 
start_times <- matrix(0, nrow = length(all_days), ncol = length(detectors))
end_times <- matrix(0, nrow = length(all_days), ncol = length(detectors))
# Are we processing the raw data into our version?
process <- F

# For each collection day...
for (a in 1:length(all_days)) {
  #...initialise the detector index
  ind <- 1
  # Initialise the processed file index.  Needed for choosing correct processed 
  # file in succeeding for loop.  If raw file is empty, then processed file does 
  # not exist.
  index <- 1
  #...set the current working directory to the correct day.
  setwd(paste0("insertfilepathhere/Published_Data/Raw/", all_days[a])) # Edit as needed.
  # List all files present.
  al_file <- list.files()
  # Select the raw data files.
  dat_file <- grep(pattern = "anon", al_file, value = T)
  # If the processed data does not need to be generated from the raw data...
  if (!process) {
    #...set the current working directory to the correct day.
    setwd(paste0("insertfilepathhere/Published_Data/Processed/", all_days[a])) # Edit as needed.
    # List all files present.
    al_file <- list.files()
    # Select the processed files.
    des_file <- grep(pattern = "processed_data", al_file, value = T)
    
    # To find any detectors that are missing from the processed files, first 
    # extract detector names from processed files.
    dat_fil_name <- strsplit(des_file, split = "_")
    # Extract names of detectors with data for this day.
    fil_nam <- sapply(dat_fil_name, "[", 1)
    # Determine which of all possible detectors has no data for this day so that 
    # they can be removed/ignored in the next for loop.
    not_here <- detectors %in% fil_nam
  }
  
  # Determine which of all possible detectors is a destination so that they can 
  # be ignored when collating destination-only data.
  imposter <- detectors %in% not_dests
  # Initialise a vector to hold the durations for which each device is detected 
  # across all functional detectors for this day.
  durations <- numeric()
  # Initialise a vector to hold the identifiers for each device detected by a detector.
  all_devs <- NULL
  # Counter for device detection durations across detectors.
  increment <- 1
  
  # For each detector...
  for (b in 1:length(dat_file)) {
    #...if we are processing the raw data...
    if (process) {
      #...read the data collected.
      # Five columns: timestamp, I/O indicating device presence/absence, device ID, 
      # whether data was collected via WiFi or not (useless) and the time since 
      # device was booted (not needed).
      y <- readLines(dat_file[b])
      # If the raw file for this detector is empty...
      if (length(y) == 0) {
        #...assign a 1x3 matrix of zeroes as the default data for this detector.
        detects[[b]] <- matrix(0, nrow = 1, ncol = 3)
        
        # If this detector is also a destination...
        if (!(imposter[b])) {
          #...assign a 1x3 matrix of zeroes as the default data for this destination.
          dest[[ind]] <- matrix(0, nrow = 1, ncol = 3)
          # Increment the destination index.
          ind <- ind + 1
        }
        
        # Skip this detector/file.
        next
      }
      # Split the file contents into individual columns.
      dat_pieces <- strsplit(y, split = " ")
      
      ## Look for any abnormalities in the file structure by checking line lengths.
      
      # Find the length of every line in this file.
      len <- sapply(dat_pieces, length)
      
      # If all lines are the same length...
      if (length(unique(len)) == 1) {
        #...then there are no issues with this file and the data can be stored 
        # in matrix form.
        x <- matrix(unlist(dat_pieces), nrow = length(y), ncol = len[1], byrow = T)
      }
      # Otherwise, if some lines are different lengths...
      else {
        #..initialise a list to find bad lines.
        errant_lines <- list()
        # Initialise a numeric vector for storing the numbers of each length line.
        num_len <- numeric()
        # Find all of the different line lengths.
        uniq_len <- unique(len)
        # For each observed line length.
        for (c in 1:length(uniq_len)) {
          #...find the number of lines with this length.
          num_len[c] <- length(which(len == uniq_len[c]))
        }
        # Remove the length of the correct lines.  Assumes that the majority of 
        # lines are correct.
        errant_len <- uniq_len[-which.max(num_len)]
        
        # For each bad length...
        for (d in 1:length(errant_len)) {
          #...find the corresponding bad lines.
          errant_lines[[d]] <- which(len == errant_len[d])
        }
        
        # Warn the user that these bad lines exist, detailing which file(s) they 
        # are in.
        print(paste0("Warning! There is a problem with ", detectors[b], " for ", 
                     all_days[a], "."))
        # Also tell the user which line(s) in these file(s) are deviant.
        print("The following lines are deviant: ")
        # For each bad line...
        for (e in 1:length(errant_lines)) {
          #...detail the line number and it's length.
          print(paste("Lines", errant_lines[[e]], "have length", errant_len))
        }
        # Select all of the correct lines from the file...
        da_piece <- sapply(dat_pieces, "[", seq(1, uniq_len[which.max(num_len)]))
        #...before converting the file contents to a matrix.
        x <- matrix(unlist(da_piece), nrow = length(y), ncol = len[max(num_len)], 
                    byrow = T)
      }
      
      # Remove unnecessary columns from raw data.
      dat <- x[, -c((ncol(x) - 1), ncol(x))]
      # Add a column stating which detector this data was collected by.
      data <- cbind(dat, rep.int(b, times = nrow(dat)))
      # Add column names to data for readability.
      colnames(data) <- c("Timestamp", "Presence", "Device ID", "Destination")
      # Write this processed data to a new file in 'Processed' folder.
      setwd(paste0("insertfilepathhere/Published_Data/Processed/", all_days[a])) # Edit as needed.
      write.table(data, file = paste0(detectors[b], "_processed_data.txt"), 
                  sep = ",", row.names = F)
      # Reset back to 'Raw' folder for subsequent detectors and/or days.
      setwd(paste0("insertfilepathhere/Published_Data/Raw/", all_days[a])) # Edit as needed.
    }
    # Otherwise, if we are not processing the data...
    else {
      #...if the detector has a processed data file/has no empty raw data file...
      if (not_here[b]) {
        #...read in the pre-processed data.
        data <- read.table(file = des_file[index], header = T, sep = ",")
        # Increment the processed file index.
        index <- index + 1
        # Extract the unique devices detected over the course of this day.
        people <- sort(unique(as.numeric(data[, 3])))
        # If this is the first detector of the first day...
        if (is.null(all_devs)) {
          #...all devices are just the devices recorded by this detector.
          all_devs <- people
        }
        # Otherwise, if this isn't the first detector of the first day...
        else {
          #...append the detected device IDs to the existing vector.
          all_devs <- c(all_devs, people)
        }
        
        # Calculate the number of data points generated by this detector on this day.
        num_dat[a, b] <- nrow(data)
        # Find the time of the first and last measurements.
        start_times[a, b] <- min(data[, 1])
        end_times[a, b] <- max(data[, 1])
        
        # For each device...
        for (f in 1:length(people)) {
          #...find the entries in the data which correspond to this device.
          entry_inds <- which(as.numeric(data[, 3]) == people[f])
          # Extract the data for this device.
          entries <- data[entry_inds, ]
          num_I <- length(which(data[, 2] == "I"))
          num_O <- length(which(data[, 2] == "O"))
          
          # If there are times where a device is first detected and a device 
          # which is first not detected...
          if (num_I > 0 && num_O > 0) {
            #...isolate the measurements recorded at this detector.
            stay <- as.matrix(entries[which(entries[, 4] == b), ])
            # Measurement timestamps.
            ts <- as.numeric(stay[, 1])
            # Detection status (either "I" or "O").
            detection <- stay[, 2]
            # Find the instances where a device arrives at the detector.
            starts <- which(detection == "I")
            
            # If this device is never recorded as arriving at this detector...
            if (length(starts) == 0) {
              #...then skip this detector.
              next
            }
            
            # For each appearance of this device at this detector...
            for (h in 1:length(starts)) {
              #...check whether the following measurement is the same type.
              same <- detection[starts[h] + 1] == detection[starts[h]]
              
              # If two successive appearances are recorded or the last measurement 
              # is an appearance...
              if (starts[h] == nrow(stay) || same) {
                #...then ignore this when calculating duration.
                next
              }
              # Otherwise, if there is a disappearance measurement for this 
              # appearance...
              else {
                #...then the start time is the appearance timestamp.
                start_time <- ts[starts[h]]
                # The end time is the disappearance timestamp.  Note: this assumes 
                # that a device is not detected at two detectors at once.
                end_time <- ts[starts[h] + 1]
              }
              
              # Time spent by this device at this detector is end time - start time.
              durations[increment] <- end_time - start_time
              # Increment the duration counter.
              increment <- increment + 1
            }
          }
        }
      }
      # Otherwise, if the detector has no processed data file/has an empty raw 
      # data file...
      else {
        #...then give it the default 1x3 matrix of zeroes.
        data <- matrix(0, nrow = 1, ncol = 3)
      }
    }
    
    # Append this data to the list containing data for all days and detectors
    detects[[b]] <- data
    # If this is the first detector with recorded measurements for this day...
    if (b == 1 && nrow(data) > 1) {
      #...then initialise the list containing data from all detectors for this day.
      all_dat <- data
    }
    # Otherwise, if this detector has recorded measurements...
    else if (nrow(data) > 1) {
      #...append it to the structure storing all measurements for this day.
      all_dat <- rbind(all_dat, data)
    }
    
    # If the detector is at a thoroughfare...
    if (imposter[b]) {
      #...do not include it in the destination data list.
      next
    }
    
    # If this detector is at a destination, include it in the corresponding list.
    dest[[ind]] <- data
    # Increment the destination index.
    ind <- ind + 1
  }
  
  # If the raw data is to be processed...
  if (process) {
    #...count the total number of devices at each detector over the course of this day.
    num_peop_det[a, ] <- sapply(detects, FUN = function(x, i) {
      # Isolate each detector column as the third column for each detector dataset.
      col <- x[, i]
      # If the detector has not recorded any devices (possible in day -1)...
      if (length(col) == 1 && col == 0) {
        #...then the number of devices detected is zero.
        out <- 0
      }
      # Otherwise, if the detector has at least one device detected for this day...
      else {
        #...then count the number of unique devices detected.
        out <- length(unique(col))
      }
      return(out)
    }, 3)
  }
  
  # Calculate the median length of time that a device remains detected for this day.
  med_dur[a] <- median(durations)
  # Calculate the total number of devices detected on this day.
  num_dev[a] <- length(unique(all_devs))
  # For readability, give the lists of detector and destination data names.
  names(detects) <- detectors
  names(dest) <- destinations
  
  # If this is the first day...
  if (a == 1) {
    #...then initialise the matrix to hold the data for all days.
    big_data <- all_dat
  }
  # Otherwise, if this is not the first day...
  else {
    #...append the data from all detectors for this day to the data structure 
    # storing the data for all days.
    big_data <- rbind(big_data, all_dat)
  }
  
  # Append all destination data for this day to the corresponding list.
  days[[a]] <- dest
}

# Name each item of the list containing data from all detectors over all days.
names(days) <- day_strings
# Name the rows and columns for readability.
row.names(num_peop_det) <- day_strings
colnames(num_peop_det) <- detectors

# Now count the total number of unique devices present at each destination for each day.
num_peop_dest <- sapply(days, FUN = function(x) {
  # Same as previous function for detectors, but destinations always record some devices.
  xy <- sapply(x, FUN = function(x, i) {
    col <- x[, i]
    # If the detector has not recorded any devices (possible in day -1)...
    if (length(col) == 1 && col == 0) {
      #...then the number of devices detected is zero.
      out <- 0
    }
    # Otherwise, if the detector has at least one device detected for this day...
    else {
      #...then count the number of unique devices detected.
      out <- length(unique(col))
    }
    return(out)
  }, 3)
  return(xy)
})

# Count the total number of measurements made during each day.
tot_num_dat <- rowSums(num_dat)

## Now to plot the numbers of unique devices recorded: by each detector, by each 
## destination, over each, and all days.

# Save these plots to the parent directory.
setwd("insertfilepathhere/Published_Data") # Edit as needed.
# Calculate the total number of devices detected by each detector over all days.
tot_peop_det <- colSums(num_peop_det)
# Calculate the total number of devices detected by each destination over all days.
tot_peop_dest <- rowSums(num_peop_dest)
# Adjust plot parameters so legend can fit in right-hand margin, where necessary, 
# and so that all x-axis labels can be read.
par("mar" = c(5, 4, 4, 6), las = 2)

# Plot a bar chart of the number of people detected by each detector each day.
barplot(height = num_peop_det, names.arg = colnames(num_peop_det), axisnames = T,
        axis.lty = 1, beside = T, xlab = "Detector", ylab = "Number of people", 
        main = "Total number of people detected by each detector for each day", 
        col = hues[1:nrow(num_peop_det)], legend.text = F)
# Add the legend.
legend("topright", inset = c(-0.15, 0), legend = row.names(num_peop_det), xpd = T,
       pch = rep(15, times = nrow(num_peop_det)), col = hues[1:nrow(num_peop_det)])
# Write plot to a PDF file.
dev.copy2pdf(file = "tot_num_detect_each_day.pdf")

# Plot a bar chart of the number of people detected by each destination each day.
barplot(height = num_peop_dest, names.arg = colnames(num_peop_dest), axisnames = T,
        axis.lty = 1, beside = T, xlab = "Destination", ylab = "Number of people", 
        main = "Total number of people detected at each destination for each day", 
        col = hues[1:nrow(num_peop_dest)], legend.text = F)
# Add the legend.
legend("topright", inset = c(-0.15, 0), legend = row.names(num_peop_dest), xpd = T,
       pch = rep(15, times = nrow(num_peop_dest)), col = hues[1:nrow(num_peop_dest)])
# Write plot to a PDF file.
dev.copy2pdf(file = "tot_num_dest_each_day.pdf")

# Plot a bar chart of the total number of people detected by each detector over all days.
barplot(height = tot_peop_det, names.arg = colnames(tot_peop_det), axisnames = T,
        axis.lty = 1, beside = T, xlab = "Destination", ylab = "Number of people", 
        main = "Total number of people detected by each detector over all days", 
        col = hues[3])
# Write plot to a PDF file.
dev.copy2pdf(file = "tot_num_detect.pdf")

# Plot a bar chart of the total number of people detected by each destination over all days.
barplot(height = tot_peop_dest, names.arg = colnames(tot_peop_dest), axisnames = T,
        axis.lty = 1, beside = T, xlab = "Destination", ylab = "Number of people", 
        main = "Total number of people detected at each destination over all days", 
        col = hues[3])
# Write plot to a PDF file.
dev.copy2pdf(file = "tot_num_dest.pdf")

# Calculate the total number of devices recorded over all days.
tot_num_dev <- length(unique(big_data[, 3]))
