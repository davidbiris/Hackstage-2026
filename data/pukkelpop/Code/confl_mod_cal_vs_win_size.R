### This script calibrates the destination choice model described in Section 3.1 
### of the accompanying paper using the conflicted data that has been collated 
### by choice_data_collation.R.  Also performs bootstrapping to find confidence 
### intervals for parameter estimates.  Only used on Day 2 data, as described in 
### Section 3.1.4 of the accompanying paper.

### Generates output files providing: final parameter estimates, bootstrap 
### confidence intervals, bootstrap average parameter estimates, and parameter 
### estimates for each bootstrap replicate.  Can also generate plots of the 
### parameter estimates (Table 3 in accompanying paper).

### Requires that data_collation_vs_occ_win_size.R has run successfully.

rm(list = ls()) # Clear variables from global environment before proceeding.
# Set seed for random number generator used in bootstrapping to ensure 
# reproducibility of results.
set.seed(1)

# Need this package for rowLogSumExp function used in LogSumExp trick.
if (!require("matrixStats")) { 
  install.packages("matrixStats", dep = T)
}

AIC_full_v2 <- function(params, all_dat1, all_dat2, all_dat3, u_term1_dat, 
                        u_term2_dat, u_term3_dat) {
  
  ### Calculates the Akaike Information Criterion (AIC, 
  ### https://en.wikipedia.org/wiki/Akaike_information_criterion) for the 
  ### destination choice model described in Section 3.1 of the accompanying 
  ### paper.  This is the function called upon by the numerical optimiser 
  ### during calibration. Assumes that the model has three parameters/predictors.
  
  ### Requires:
  ### 1. The values of the variable parameters of the model/the parameters that
  ### are being optimised.
  ### 2. A matrix of predictor values corresponding to the first value in the 
  ### parameter vector for all possible choice alternatives for all choices.
  ### 3. A matrix of predictor values corresponding to the second value in the 
  ### parameter vector for all possible choice alternatives for all choices.
  ### 4. A matrix of predictor values corresponding to the third value in the 
  ### parameter vector for all possible choice alternatives for all choices.
  ### 5. A vector of predictor values for each chosen alternative corresponding 
  ### to the first value in the parameter vector for all choices.
  ### 6. A vector of predictor values for each chosen alternative corresponding 
  ### to the second value in the parameter vector for all choices.
  ### 7. A vector of predictor values for each chosen alternative corresponding 
  ### to the third value in the parameter vector for all choices.
  
  ### Returns the final AIC.
  
  ## First, separate the predictor data of the model.
  
  # How many parameters does the model have?
  num_params <- length(params)
  
  # Calculate the occupancy, distance, and desirability terms of Equation 2 in 
  # the accompanying paper.
  occ_term <- params[1]*u_term1_dat
  dist_term <- params[2]*u_term2_dat
  des_term <- params[3]*u_term3_dat
  
  # Find the utilities of each destination.
  util <- occ_term + dist_term + des_term
  norm_const_exp <- as.matrix(params[1]*all_dat1 + params[2]*all_dat2 + params[3]*all_dat3)
  
  ## To prevent numerical underflow issues during calculation, use the LogSumExp trick.
  ## https://gregorygundersen.com/blog/2020/02/09/log-sum-exp/
  
  # First, find the maximum value of each column of the normalisation constant matrix.
  c <- apply(norm_const_exp, MARGIN = 1, FUN = max)
  # Apply the LogSumExp trick.
  norm_const2 <- c + rowLogSumExps(norm_const_exp - c)
  
  # Calculate the negative log-likelihood for the model described in Equations 1 
  # and 2 of the accompanying paper.
  negloglik <- -sum(util) + sum(norm_const2)
  
  # If something has gone wrong somewhere in the calculation...
  if (is.na(negloglik)) {
    #...point it out.
    print("It's gone wrong now :(")
  }
  # Calculate the AIC value for the model given the data.
  AIC <- 2*(negloglik + num_params)
  # Return the final AIC for this set of parameter values and data.
  return(AIC)
}

# The number of times to run the calibration for a given set of data.  Helps 
# avoid the initial value problem of numerical optimisation.
calib_iter <- 10

# Set current working directory to parent directory containing all processed data.
setwd("insertfilepathhere/Published_Data/Processed") # Edit as needed.
# List each day available.
all_days <- list.dirs(recursive = F, full.names = F)
# Data does not exist for Day minus 1.
most_days <- all_days[-length(all_days)]
# Convert directory names into more human-friendly versions.
day_strings <- c("Day 1", "Day 2", "Day 3", "Day -1")
# Number of bootstrap replicates.
replicates <- 2
# The proportion of the total data to be selected for each bootstrap replicate.
percent <- 0.25
# Number of parameters in the model (see Equation 2 in the accompanying 
# paper for details).
num_par <- 3
# Record the final parameter estimates for each calibration iteration.
est_params <- matrix(nrow = calib_iter, ncol = num_par)

# This matrix stores the initial parameter values for the calib_iter number of 
# iterations of the calibration for a given set of original parameter values.
init_params <- matrix(nrow = calib_iter, ncol = num_par)

# Vector containing the different averaging window widths.  Note that 5400 is 
# the width used for generating the results in Section 3.2 of the accompanying 
# paper.
av_int <- c(1800, 3600, 5400, 7200, 9000, 10800)
# Performing bootstrapping for all average window widths can take a while, so 
# provide the option to run it.
# Boolean controlling whether calibration and bootstrapping should be conducted.
# Warning! Cannot plot results when this is True!
calc <- F
# Matrix to store the average bootstrap parameter estimates for all window widths.
all_par_ests <- matrix(nrow = num_par, ncol = length(av_int))
# Matrix to store the lower confidence intervals for all window widths.
all_lower_bounds <- matrix(nrow = num_par, ncol = length(av_int))
# Matrix to store the upper confidence intervals for all window widths.
all_upper_bounds <- matrix(nrow = num_par, ncol = length(av_int))

# For each averaging window width...
for (b in 1:length(av_int)) {
  #...initialise vectors to store the predictor values for the chosen destinations.
  des_occs <- numeric()
  des_dists <- numeric()
  des_des <- numeric()
  # Initialise a vector to store the final AIC values from all calibration iterations.
  min_AIC <- numeric()
  # State the name of the file containing the collated choice data.
  in_file <- paste0(most_days[2], "_win=", av_int[b], "_confl_all_choice_data.csv")
  # The name of the file detailing which choices are part of a conflict.
  confl_file <- paste0(most_days[2], "_conflict_choices.txt")
  # The name of the output file containing the parameter estimates from every 
  # bootstrap replicate.
  boot_out_file <- paste0((percent * 100), "%_confl_data_win_size=", av_int[b], 
                          "_boot_par_ests_", most_days[2], ".txt")
  # The name of the output file containing the bootstrap confidence intervals.
  ci_out_file <- paste0("win_size=", av_int[b], "_boot_ci_confl_", most_days[2], 
                        ".txt")
  # The name of the output file containing the average parameter estimates over all 
  # bootstrap replicates.
  par_ests_file <- paste0((percent * 100), "%_confl_data_win_size=", av_int[b], 
                          "_av_boot_par_ests_", most_days[2], ".txt")
  
  # If we are calibrating the model and running bootstrapping...
  if (calc) {
    #...set the current working directory to the correct day.
    setwd(paste0("insertfilepathhere/Published_Data/Processed/", most_days[2])) # Edit as needed.
    # Read in collated choice data.
    all_choice_data <- read.csv(file = in_file)
    # Calculate the number of destinations using the number of model parameters.
    num_dest <- (ncol(all_choice_data) - 2) / 3
    # Extract the chosen and current destinations.
    chosen_dests <- all_choice_data[, 1]
    curr_dests <- all_choice_data[, 2]
    # State which columns contain the occupancies, distances, and desirabilities.
    occ_columns <- 3:(num_dest + 2)
    dist_columns <- (num_dest + 3):(2*num_dest + 2)
    des_columns <- (2*num_dest + 3):(3*num_dest + 2)
    # Pick out the destination occupancies.
    occs <- all_choice_data[, occ_columns]
    # Pick out the destination distances.
    dists <- all_choice_data[, dist_columns]
    # Pick out the destination desirabilities.
    desires <- all_choice_data[, des_columns]
    # Find the destination IDs.
    dest_ind <- sort(unique(chosen_dests))
    
    # For each destination...
    for (l in 1:length(dest_ind)) {
      #...isolate only those choices where this destination is chosen.
      dest_choices <- which(chosen_dests == dest_ind[l])
      # Find the occupancy, distance, and desirability of all the choices where 
      # this destination was chosen.
      des_occs[dest_choices] <- occs[dest_choices, l]
      des_dists[dest_choices] <- dists[dest_choices, l]
      des_des[dest_choices] <- desires[dest_choices, l]
    }
    
    ## Now to do the bootstrapping for this dataset.
    
    # Collate all choice data.
    data <- cbind(des_occs, occs, des_dists, dists, des_des, desires)
    # Read in which choices are part of a conflict.
    all_conflicts <- read.table(file = confl_file, sep = ",")
    # This file records only one of the two choices involved in a conflict, so the 
    # other choice also needs to be included.
    duality <- all_conflicts[, 1] + 1
    # This structure gives all choices which are part of a conflict.
    all_confl_choice <- c(all_conflicts[, 1], duality)
    # Initialise a matrix to store the parameter estimates for every bootstrap 
    # replicate.
    final_est_params <- matrix(nrow = replicates, ncol = num_par)
    
    # For each bootstrap replicate...
    for (r in 1:replicates) {
      #...randomly choose a proportion of the choices to be used for calibration.
      indices <- sample.int(nrow(data), size = round(percent * nrow(data), digits = 0))
      # Select the choice data used in this replicate.
      samp <- data[indices, ]
      # Create a copy of the original sample, for any necessary debugging.
      samp2 <- samp
      
      # Find out which of the selected choice data are part of a conflict.
      chos_confl <- which(indices %in% all_confl_choice)
      
      # If this replicate uses data which are part of a conflict...
      if (length(chos_confl) != 0) {
        #...for each conflicted choice...
        for (b in 1:length(chos_confl)) {
          #...isolate the conflicted choice.
          confl_ind <- indices[chos_confl[b]]
          # Then randomly select one of the two chosen destinations involved as the 
          # actual chosen destination.
          # First, generate a random number between 0 and 1.
          jenga <- runif(1)
          
          # If this is choice has been recorded already...
          if (confl_ind %in% all_conflicts[, 1]) {
            #...then the other choice in this conflict must also be included.
            confl_choices <- data[confl_ind:(confl_ind + 1), ]
            
            # If the random number is greater than 0.5...
            if (jenga > 0.5) {
              #...then the final chosen destination is the other choice.
              samp2[chos_confl[b], ] <- confl_choices[2, ]
            }
            
            # Move onto the next conflict.
            next
          }
          # Otherwise, if this choice has not already been recorded...
          else {
            #...then the other choice (which has been recorded before) must be 
            # included.
            confl_choices <- data[(confl_ind - 1):confl_ind, ]
            
            # If the random number is greater than 0.5...
            if (jenga < 0.5) {
              #...then the final chosen destination is the recorded choice.
              samp2[chos_confl[b], ] <- confl_choices[1, ]
            }
          }
        }
      }
      
      # Calculate the number of destinations using the number of model parameters.
      num_dest <- (ncol(data) - num_par) / num_par
      # Isolate the occupancy of all chosen destinations.
      u_term1_dat <- data[indices, 1]
      # Isolate the occupancies of all destinations.
      all_dat1 <- data[indices, 2:(num_dest + 1)]
      # Isolate the occupancy of all chosen destinations.
      u_term2_dat <- data[indices, (num_dest + 2)]
      # Isolate the distances of all destinations.
      all_dat2 <- data[indices, (num_dest + 3):(2 * (num_dest + 1))]
      # Isolate the occupancy of all chosen destinations.
      u_term3_dat <- data[indices, (2 * num_dest + 3)]
      # Isolate the desirabilities of all destinations.
      all_dat3 <- data[indices, (2 * (num_dest + 2)):(3 * num_dest + num_par)]
      
      # Initialise vectors to store the final AIC and desire parameter estimates 
      # obtained from each calibration iteration.
      min_AIC <- numeric()
      
      # For each calibration iteration...
      for (y in 1:calib_iter) {
        #...randomly select the initial parameters for the optimiser.  Do 
        # this by sampling from a continuous uniform distribution with arbitrary 
        # minimum and maximum values.
        # Do this for the occupancy parameter...
        init_params[y, 1] <- runif(1, min = -5, max = 5)
        #...then the distance parameter...
        init_params[y, 2] <- runif(1, min = -5, max = 5)
        #...and finally, the desire parameter.
        init_params[y, 3] <- runif(1, min = -5, max = 5)
        
        # Now we perform the numerical optimisation.
        fit <- optim(par = init_params[y, ], fn = AIC_full_v2, 
                     all_dat1 = all_dat1, all_dat2 = all_dat2, all_dat3 = all_dat3, 
                     u_term1_dat = u_term1_dat, u_term2_dat = u_term2_dat, 
                     u_term3_dat = u_term3_dat, method = "Nelder-Mead", hessian = F)
        # Record the final values of the estimated parameters...
        est_params[y,] <- fit$par
        #...and the corresponding final value of the AIC.
        min_AIC[y] <- fit$value
      }
      
      # The best parameters are the ones that give the smallest AIC.
      final_est_params[r, ] <- est_params[which(min_AIC == min(min_AIC))[1], ]
    }
    
    # Add column names for readability.
    colnames(final_est_params) <- c("Occupancy", "Distance", "Desire")
    # Reset current working directory to store outputs.
    setwd("insertfilepathhere/Published_Data/Processed") # Edit as needed.
    # Calculate the average parameter estimates over all bootstrap replicates.
    av_par_est <- colMeans(final_est_params)
    # Initialise the matrix to store the bootstrap confidence intervals for each 
    # parameter.
    conf_int <- matrix(nrow = num_par, ncol = 2)
    
    # For each model parameter...
    for (a in 1:ncol(final_est_params)) {
      #...estimate the bootstrap confidence intervals as the 5% and 95% quantiles of 
      # the resultant bootstrap distribution of parameter estimates.
      conf_int[a, ] <- quantile(final_est_params[, a], probs = c(0.05, 0.95), names = F)
    }
    
    # Note which parameters are which.
    names(av_par_est) <- colnames(final_est_params)
    # Note which parameters are which.
    row.names(conf_int) <- colnames(final_est_params)
    # Add column names for readability.
    colnames(conf_int) <- c("Lower", "Upper")
    # Write the average bootstrap parameter estimates to file.
    write.table(av_par_est, file = par_ests_file, sep = ",", row.names = T, 
                col.names = F)
    # Write all bootstrap parameter estimates to file.
    write.table(final_est_params, file = boot_out_file, sep = ",", row.names = F, 
                col.names = c("Occupancy", "Distance", "Desire"))
    # Write the bootstrap confidence intervals to file.
    write.table(conf_int, file = ci_out_file, sep = ",")
  }
  # Otherwise, if we are not calibrating the model and running bootstrapping...
  else {
    #...read in the average bootstrap parameter estimates.
    av_par_est <- read.table(file = par_ests_file, sep = ",", header = F, 
                             row.names = 1)
    # Read in the bootstrap confidence intervals.
    conf_int <- read.table(file = ci_out_file, sep = ",", header = T, row.names = 1)
    # Isolate the average parameter estimates and lower and upper confidence intervals.
    all_par_ests[, b] <- av_par_est[, 1]
    all_lower_bounds[, b] <- conf_int[, 1]
    all_upper_bounds[, b] <- conf_int[, 2]
  }
}

## Now plot the results of the calibration and bootstrapping.
## WARNING! Does not work when calc = T

# Set margins for plots.
par(mar = c(5, 5, 4, 8))
# Set the positions of the x-axis tick marks.
x_ax_tick_mark <- seq(2.5, by = 4, length.out = length(av_int))
# Set the x-coordinates for the error bars.
conf_int_x <- c(1.5, 2.5, 3.5, 5.5, 6.5, 7.5, 9.5, 10.5, 11.5, 13.5, 14.5, 15.5, 
                17.5, 18.5, 19.5, 21.5, 22.5, 23.5)
# Set the y-coordinates of the ends of the error bars.
lower <- as.numeric(all_lower_bounds)
upper <- as.numeric(all_upper_bounds)

# Add a legend to the right of the plot.
leg_args <- list(x = "topright", xpd = T, inset = c(-0.2, 0))
# Create a bar plot without axes for the bootstrap averaged parameter estimates.
barplot(height = all_par_ests, beside = T, xlab = "Window width / data points", 
        ylab = "Parameter estimate", axes = F, ylim = c((min(lower) - 0.1), (max(upper) + 0.1)),
        legend.text = c("Occupancy", "Distance", "Desire"), args.legend = leg_args,
        main = "How estimates of each model parameter using conflicted destination \nsequences vary with occupancy rolling average window width")
# Add error bars.
arrows(x0 = conf_int_x, y0 = lower, y1 = upper, angle = 90, code = 3, 
       col = rep("black", times = length(lower)), lwd = rep(3, times = length(lower)))
# Add x-axis.
axis(1, at = x_ax_tick_mark, labels = av_int)
# Add y-axis.
axis(2)
# Write the resultant plot to file.
dev.copy2pdf(file = "par_est_vs_win_width_confl_data.pdf")