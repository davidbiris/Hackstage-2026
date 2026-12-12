"""Counts people passing through a gate from a camera that looks down on it.

    flow.py       the counter: each head adds the share of the band it has walked
    detectors.py  where the head positions come from (swappable)
    video.py      runs a detector and the counter over a video
    truth.py      ground truth from annotated tracks, to check a count against
    publish.py    reports the counts to the Live ops backend while a video is counted
    run.py        command line:  python -m gatecount.run clip.mp4
"""
