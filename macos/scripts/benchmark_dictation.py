"""Shared word error measurement for local recognition experiments."""
import re
from unicodedata import normalize


def words(text):
    return re.findall(r'[^\W_]+', normalize('NFKC', text).lower().replace("'", "").replace("’", ""))


def errors(a, b):
    row = list(range(len(b)+1))
    for i, left in enumerate(a):
        nxt = [i+1]
        for j, right in enumerate(b):
            nxt.append(min(row[j]+(left != right), nxt[j]+1, row[j+1]+1))
        row = nxt
    return row[-1]
