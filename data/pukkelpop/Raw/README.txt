This folder contains the mobility data gathered at the Pukkelpop 2012 festival (15th-18th of August 2012).  There is one folder called "day minus 1", indicating the day before the actual start of the festival, on which a subset of festival locations were already open to a limited audience.  The actual festival days have folders called "day1", "day2" and "day3".  Each file in each folder contains the data for exactly one detector.

The files are structured as follows:
- The filename has the following format: <detectorname>-<latitude>-<longitude>
    The name of each detector is based on a landmark close to the detector.  For instance, most detectors are named after the stage where they were placed.
    The latitudes and longitudes of the detectors are mapped in the map.kml file in the same directory. Furthermore, the file map.png shows the positions of the different stages at the Pukkelpop festival, along with the detectors.
- Every line in each file has the following format: <Unix timestamp> <I/O> <MAC address> WiFi <time since boot>
    The Unix timestamp gives the current system time, at GMT+2.
    "I" means the device is now 'in range' of the detector.
    "O" means the device is no longer in range of the detector. A device remains in range (and thus, detected) for the entire period between an "I"-line and its corresponding "O"-line
    The anonymized MAC address provides a unique identifier for the device, without any relation to the original device's MAC address (we don't use hashing or any other method that could lead to brute-force de-anonymization).
    The time since boot provides the number of seconds since the device was booted. It is used for calculating the correct system time*, and can safely be ignored.

It might seem that some devices never exit a detector's range. This is due to implementation and power issues during the Pukkelpop festival. In our own processing, we considered a device to be 'out of range' at the start of the next detection round if no "O" rule for this device was detected.

Some detectors had technical issues (broken antenna, power interruptions, ...) such that their number of detections largely deviates from other detectors' data.
    
For reference, we included time tables for the three main festival days, as separate PDF documents in the root folder.

* The time since boot was needed because Raspberry Pi's do not have a persistent internal wall clock. Instead, the Raspberry Pi has to get its time from an external source after boot. To overcome the period between boot time and the time the RPi receives the correct wall clock time, we use this value.
