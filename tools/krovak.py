"""Inverse Krovak (S-JTSK, EPSG:5514 axes as positive Y/X) -> Bessel lat/lon.
Used only to get the meridian convergence (grid north vs true north)."""
import math
a = 6377397.155; f = 1 / 299.1528128; e2 = 2 * f - f * f; e = math.sqrt(e2)
phiC = math.radians(49.5); lam0 = math.radians(24 + 50 / 60)
alphaC = math.radians(30 + 17 / 60 + 17.30311 / 3600); phiP = math.radians(78.5); kP = 0.9999
A = a * math.sqrt(1 - e2) / (1 - e2 * math.sin(phiC) ** 2)
B = math.sqrt(1 + e2 * math.cos(phiC) ** 4 / (1 - e2))
g0 = math.asin(math.sin(phiC) / B)
t0 = math.tan(math.pi / 4 + g0 / 2) * ((1 + e * math.sin(phiC)) / (1 - e * math.sin(phiC))) ** (e * B / 2) / math.tan(math.pi / 4 + phiC / 2) ** B
n = math.sin(phiP); r0 = kP * A / math.tan(phiP)

def inverse(Y, X):
    """Y = westing, X = southing (both positive, metres). Returns (lat, lon) degrees on Bessel."""
    r = math.hypot(X, Y); th = math.atan2(Y, X); D = th / n
    T = 2 * (math.atan((r0 / r) ** (1 / n) * math.tan(math.pi / 4 + phiP / 2)) - math.pi / 4)
    U = math.asin(math.cos(alphaC) * math.sin(T) - math.sin(alphaC) * math.cos(T) * math.cos(D))
    V = math.asin(math.cos(T) * math.sin(D) / math.cos(U))
    lam = lam0 - V / B
    phi = U
    for _ in range(10):
        phi = 2 * (math.atan(t0 ** (-1 / B) * math.tan(U / 2 + math.pi / 4) ** (1 / B) * ((1 + e * math.sin(phi)) / (1 - e * math.sin(phi))) ** (e / 2)) - math.pi / 4)
    return math.degrees(phi), math.degrees(lam)

def grid_north_azimuth(Y, X, d=50.0):
    """True azimuth (deg, clockwise from true north) of the grid-north direction (-X) at (Y, X)."""
    p1 = inverse(Y, X); p2 = inverse(Y, X - d)
    dphi = p2[0] - p1[0]; dlam = (p2[1] - p1[1]) * math.cos(math.radians(p1[0]))
    return math.degrees(math.atan2(dlam, dphi))
