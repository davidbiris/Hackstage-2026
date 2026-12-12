### This script extracts the distance between destinations from Bonné's data for 
### the music festival.  Calculates distance based on the latitude and longitude 
### coordinates stored in the raw data filenames.  For further information, see 
### Section 3.1.2 of the accompanying paper.

### This script can be run immediately.

### Requires the data provided in the 'Raw' folder of the repository.

rm(list = ls()) # Clear variables from global environment before proceeding.

# Need this package for calculating distance between two pairs of 
# latitude-longitude coordinates.
if (!require("geosphere")) { 
  install.packages("geosphere", dep = T)
}

## Extract all the detector names and coordinates from the filenames from day 1.  
## These detectors are present in all other days.

# Set current working directory to day 1.
setwd("insertfilepathhere/Published_Data/Raw/day1")
# List the names of all files in this directory.
all_files <- list.files()
# Isolate only the raw data files.
al_file <- grep(pattern = "anon", all_files, value = T)
# Split the names by '-' to separate information.
name_split <- strsplit(al_file, split = "-")
# Detector names are the first part.
detectors <- sapply(name_split, "[", 1)
# Latitude coordinates are the second part.
lats <- sapply(name_split, "[", 2)
# Longitude coordinates are the third part.
longs <- sapply(name_split, "[", 3)
# Remove detectors at thoroughfares.
destinations <- detectors[-seq(5, 10)]
# Remove detectors at thoroughfares.
latits <- lats[-seq(5, 10)]
# Remove detectors at thoroughfares.
longits <- longs[-seq(5, 10)]

## Now calculate the distance between every pair of destinations as a matrix and 
## output to file.

# Convert latitude and longitude to numbers for subsequent distance calculation.
latitudes <- as.numeric(latits)
longitudes <- as.numeric(longits)
# Bind the coordinates of each destination together for input into distance function.
dest_coords <- cbind(longitudes, latitudes)
# Generate distance matrix of geographical distances between destinations using 
# the Vincenty Ellipsoid Great Circle Distance metric, believed to be the most 
# accurate way of calculating distances between two points on the Earth's surface.
distance <- distm(dest_coords, fun = distVincentyEllipsoid)
# Add row and column names for readability.
row.names(distance) <- destinations
colnames(distance) <- destinations
# Set directory in which to store the distance file.
setwd("insertfilepathhere/Published_Data/Processed")
# Write distances to file.
write.table(distance, row.names = F, col.names = F, file = "dest_dists.txt", 
            sep = ",")

## Now normalise distance and write to file.

# Find the maximum distance between two destinations...
max_dist <- max(distance)
#...and divide all distances by it.
norm_distance <- distance / max_dist
# Write subsequently normalised distances to their own file.
write.table(norm_distance, row.names = F, col.names = F, 
            file = "norm_dest_dists.txt", sep = ",")