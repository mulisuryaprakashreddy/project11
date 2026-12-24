"""Recover faint writing for screenshot bounds only."""
import cv2 as cv
import numpy as np


def recover(image, mask, em):
    h, w = mask.shape
    scale = min(1., 1600 / max(h, w))
    gray = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
    if scale < 1:
        gray = cv.resize(gray, None, fx=scale, fy=scale, interpolation=cv.INTER_AREA)
    unit = max(8, em * scale)
    size = max(9, round(.75 * unit) | 1)
    paper = cv.morphologyEx(gray, cv.MORPH_CLOSE, np.ones((size, size), np.uint8))
    delta = cv.subtract(paper, gray)
    # Remove the continuous part of notebook lines, retaining crossing strokes.
    length = round(3.5 * unit) | 1
    line = np.ones((1, length), np.uint8)
    ruled = cv.max(cv.morphologyEx(delta, cv.MORPH_OPEN, line),
                   cv.morphologyEx(delta, cv.MORPH_OPEN, line.T))
    contrast = cv.subtract(delta, ruled)
    threshold = max(22, float(np.percentile(contrast[::4, ::4], 65))*4)
    ink = (contrast > threshold).astype(np.uint8)
    n, cc, stats, _ = cv.connectedComponentsWithStats(ink)
    x, y, a, b, area = stats.T
    keep = ((area > .024*unit**2) & (b > .17*unit) & (b < 3*unit)
            & (a < 8*unit) & (x > .008*gray.shape[1])
            & (x+a < .992*gray.shape[1]) & (a < 9*b) & (b < 6*a) & (a > .11*unit))
    keep[0] = False
    extras = keep[cc].astype(np.uint8)
    seed = mask if scale == 1 else cv.resize(mask, gray.shape[::-1], interpolation=cv.INTER_AREA)
    # A remote hand, desk edge or page decoration can resemble a pen stroke.
    # Accept new writing only near the original ink, with more horizontal
    # reach for the gap between an isolated number and its answer.
    reach = cv.dilate(seed, np.ones((round(4*unit)|1, round(12*unit)|1), np.uint8))
    count, groups, _, _ = cv.connectedComponentsWithStats(
        cv.dilate(extras, np.ones((max(3,round(.6*unit))|1, max(3,round(1.8*unit))|1),np.uint8)))
    near = np.bincount(groups[(extras & reach)>0], minlength=count)
    eligible = near > .065*unit**2
    eligible[0] = False
    extras &= eligible[groups]
    if scale < 1:
        extras = cv.resize(extras, (w, h), interpolation=cv.INTER_NEAREST)
    return mask | extras

