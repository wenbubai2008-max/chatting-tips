import re, json, collections, pathlib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.svm import LinearSVC
from sklearn.preprocessing import normalize

ROOT = pathlib.Path(__file__).resolve().parents[2]
ML_DIR = ROOT / 'scripts' / 'ml'

STOP = set('nih sih dong deh tuh banget bgt yah lah'.split())
MAP = dict(x.split(':') for x in (
    'ga:gak gk:gak ngga:gak nggak:gak enggak:gak tidak:gak '
    'blm:belum udh:udah sudah:udah km:kamu aq:aku ak:aku '
    'bgt:banget jgn:jangan tlp:telepon telpon:telepon lg:lagi '
    'rindu:kangen merindukan:kangen pesan:chat pekerjaan:kerja '
    'kerjaan:kerja sempet:sempat'
).split())

def norm(s):
    s = re.sub(r'([a-z])\1{2,}', r'\1', s.lower())
    return ' '.join(MAP.get(w, w) for w in re.findall('[a-z0-9]+', s) if w not in STOP)

def features(s):
    w = s.split()
    return (
        w
        + ['~' + a + '_' + b for a, b in zip(w, w[1:])]
        + ['#' + k[i:i+3] for word in w if len(word) >= 4 for k in ['^' + word + '$'] for i in range(len(k) - 2)]
    )

v31 = json.load(open(ROOT / 'tests/fixtures/v31-eval500-frozen.json', encoding='utf8'))
v32_blind = json.load(open(ROOT / 'tests/fixtures/v32-blind500-frozen.json', encoding='utf8'))
v34_blind = json.load(open(ROOT / 'tests/fixtures/v34-blind500-frozen.json', encoding='utf8'))
topics = {t['id'] for t in json.load(open(ROOT / 'data/reply-topics.json', encoding='utf8'))}

pairs = json.load(open(ML_DIR / 'train.json', encoding='utf8'))
for line in open(ML_DIR / 'extra.tsv', encoding='utf8'):
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    t, x = line.split('\t', 1)
    pairs.extend((k.strip(), t.strip()) for k in x.split('|') if k.strip())

# Strictly exclude exact normalized collisions with BOTH v31 dev and v32 blind evaluation sets!
avoid = {norm(c['msg']) for c in v31} | {norm(c['msg']) for c in v32_blind} | {norm(c['msg']) for c in v34_blind}
d = collections.defaultdict(set)
skipped_avoid = 0
for s, t in pairs:
    ns = norm(s)
    if not ns or t not in topics:
        continue
    if ns in avoid:
        skipped_avoid += 1
        continue
    d[ns].add(t)

x, y = zip(*[(s, next(iter(t))) for s, t in d.items() if len(t) == 1])
v = TfidfVectorizer(analyzer=features, min_df=2, norm=None)
X = v.fit_transform(x)
Q = v.transform([norm(t['msg']) for t in v31])
names = v.get_feature_names_out()
w = np.array([0.38 if k.startswith('#') else 1.15 if k.startswith('~') else 1.0 for k in names])
X, Q = [normalize(z.multiply(w)) for z in (X, Q)]

clf = LinearSVC(C=1.8, dual=True, random_state=10, max_iter=4000).fit(X, y)
C = clf.classes_
W = np.rint(clf.coef_ * 100).astype(int)
B = np.round(clf.intercept_, 5)

S = (Q @ W.T) / 100 + B
order = np.argsort(-S, axis=1)
top1 = sum(C[o[0]] in t['expected'] for t, o in zip(v31, order))
top3 = sum(any(c in t['expected'] for c in C[o[:3]]) for t, o in zip(v31, order))
rom1 = sum(C[o[0]] in t['expected'] and t['cat'] == 'romance' for t, o in zip(v31, order))
print(f'Train samples: {X.shape[0]}, features: {X.shape[1]}, classes: {len(C)}, skipped_eval_collisions: {skipped_avoid}')
print(f'V3.1 dev LinearSVM top1={top1}/{len(v31)} ({top1/len(v31)*100:.1f}%), top3={top3}/{len(v31)} ({top3/len(v31)*100:.1f}%), romance_top1={rom1}/150')

model = {'classes': list(C), 'bias': B.tolist(), 'features': {}}
for j, k in enumerate(names):
    a = W[:, j]
    ids = np.where(a != 0)[0]
    model['features'][k] = [round(float(v.idf_[j] * w[j]), 5)] + [int(n) for i in ids for n in (i, a[i])]

out_path = ROOT / 'data/spario-model.json'
json.dump(model, open(out_path, 'w', encoding='utf8'), separators=(',', ':'))
print(f'Saved {out_path} ({out_path.stat().st_size / 1024:.1f} KiB)')
