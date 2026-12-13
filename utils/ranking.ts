import { Applicants, SawScoreType } from "./types";

// const pairwiseMatrix = [
//     [1.00, 4.00, 1/4, 3.00], 
//     [1/4, 1.00, 1/6, 2.00], 
//     [4.00, 6.00, 1.00, 5.00], 
//     [1/3, 0.50, 0.20, 1.00]  

// ];
const pairwiseMatrix: number[][] = [
    [1.00, 4.00, 0.25, 3.00], 
    [0.25, 1.00, 0.17, 2.00], 
    [4.00, 6.00, 1.00, 5.00], 
    [0.33, 0.50, 0.20, 1.00]
];

export const calculateAHPWeights = (matrix: number[][]): number[] =>  {
    const n = matrix.length;
    
    const columnSums: number[] = matrix[0].map((_, colIndex) => matrix.reduce((sum, row) => sum + row[colIndex], 0));
    const normalizedMatrix: number[][] = matrix.map(row => row.map((val, j) => val / columnSums[j]));
    
    const weights: number[] = normalizedMatrix.map(row => row.reduce((sum, val) => sum + val, 0) / n);
    return weights;
}

/** Saaty's random consistency index by matrix size (n = 1..10). */
export const RANDOM_INDEX: Record<number, number> = {
    1: 0, 2: 0, 3: 0.58, 4: 0.90, 5: 1.12, 6: 1.24, 7: 1.32, 8: 1.41, 9: 1.45, 10: 1.49,
};

/** A consistency ratio above this means the comparisons contradict each other too much. */
export const CR_THRESHOLD = 0.10;

export type PairwiseInput = { criteriaNameA: string; criteriaNameB: string; value: number };

export type ConsistencyResult = {
    /** Number of criteria. */
    n: number;
    weights: number[];
    lambdaMax: number;
    ci: number;
    ri: number;
    /** Consistency ratio CI / RI; 0 when n <= 2 (always consistent). */
    cr: number;
    isConsistent: boolean;
    /** The comparison that disagrees most with the derived weights; null when n <= 2. */
    worstPair: { criterionA: string; criterionB: string; given: number; implied: number } | null;
};

/**
 * Builds the reciprocal pairwise matrix for `names` (in that order). Each pair says
 * "A is `value` times as important as B" (1-9), so a[A][B] = value and a[B][A] = 1/value.
 */
export const buildPairwiseMatrix = (names: string[], pairs: PairwiseInput[]): number[][] => {
    const index = new Map(names.map((name, i) => [name, i]));
    const matrix: number[][] = names.map((_, i) => names.map((__, j) => (i === j ? 1 : 0)));
    for (const pair of pairs) {
        const i = index.get(pair.criteriaNameA);
        const j = index.get(pair.criteriaNameB);
        if (i === undefined || j === undefined || i === j) continue;
        matrix[i][j] = pair.value;
        matrix[j][i] = 1 / pair.value;
    }
    return matrix;
};

/** Unordered pairs of `names` that `pairs` does not compare. */
export const missingPairs = (names: string[], pairs: PairwiseInput[]): [string, string][] => {
    const seen = new Set(pairs.map((p) => [p.criteriaNameA, p.criteriaNameB].sort().join('\u0000')));
    const missing: [string, string][] = [];
    for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
            if (!seen.has([names[i], names[j]].sort().join('\u0000'))) missing.push([names[i], names[j]]);
        }
    }
    return missing;
};

/**
 * AHP consistency check: lambda_max from A·w, CI = (lambda_max - n) / (n - 1), CR = CI / RI.
 * The worst pair is the one whose given value is furthest (on a log scale) from w_i / w_j.
 */
export const calculateConsistency = (matrix: number[][], names: string[] = []): ConsistencyResult => {
    const n = matrix.length;
    const weights = n > 0 ? calculateAHPWeights(matrix) : [];

    if (n <= 2) {
        return { n, weights, lambdaMax: n, ci: 0, ri: 0, cr: 0, isConsistent: true, worstPair: null };
    }

    const weightedSums = matrix.map((row) => row.reduce((sum, a, j) => sum + a * weights[j], 0));
    const lambdaMax = weightedSums.reduce((sum, ws, i) => sum + ws / weights[i], 0) / n;
    const ci = (lambdaMax - n) / (n - 1);
    const ri = RANDOM_INDEX[n] ?? RANDOM_INDEX[10];
    const cr = ci / ri;

    let worst: ConsistencyResult['worstPair'] = null;
    let worstDeviation = -1;
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const implied = weights[i] / weights[j];
            const deviation = Math.abs(Math.log(matrix[i][j] / implied));
            if (deviation > worstDeviation) {
                worstDeviation = deviation;
                worst = { criterionA: names[i] ?? String(i), criterionB: names[j] ?? String(j), given: matrix[i][j], implied };
            }
        }
    }

    return { n, weights, lambdaMax, ci, ri, cr, isConsistent: cr <= CR_THRESHOLD, worstPair: worst };
};

/** TOPSIS NEW CALCULATION */
function normalizeMatrix(matrix: number[][]): number[][] {

    const n = matrix[0].length;
    const m = matrix.length;
    const colNorms = Array(n).fill(0);
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < m; i++) {
        colNorms[j] += matrix[i][j] ** 2;
        }
        colNorms[j] = Math.sqrt(colNorms[j]);
    }
    return matrix.map(row => row.map((val, j) => val / (colNorms[j] || 1)));
}

export type CriterionBreakdown = { raw: number; normalized: number; weighted: number };

/**
 * TOPSIS over `applicants` (one numeric property per criterion name). Returns rows sorted by
 * closeness score, each with its rank (ties share a rank), distances to the ideal (sPlus) and
 * anti-ideal (sMinus), and the raw/normalized/weighted value per criterion.
 */
export const topsis = (applicants: Record<string, any>[], criteriaNames: string[], isBenefit: boolean[], weights: number[]): SawScoreType[] => {
    if (applicants.length === 0) return [];
    const decisionMatrix = applicants.map(app => criteriaNames.map(c => Number(app[c] ?? 0)));

    // 1. Normalize
    const normMatrix = normalizeMatrix(decisionMatrix);

    // 2. Apply weights
    const weighted = normMatrix.map(row => row.map((val, j) => val * weights[j]));

    // 3. Ideal best/worst
    const idealBest: number[] = [];
    const idealWorst: number[] = [];
    for (let j = 0; j < criteriaNames.length; j++) {
        const col = weighted.map(r => r[j]);
        if (isBenefit[j]) {
        idealBest[j] = Math.max(...col);
        idealWorst[j] = Math.min(...col);
        } else {
        idealBest[j] = Math.min(...col);
        idealWorst[j] = Math.max(...col);
        }
    }

    // 4. Distances and closeness coefficient. A lone applicant is trivially the best (score 1).
    const scores: SawScoreType[] = applicants.map((app, i) => {
        const { id, name, ...appWithoutId } = app;
        const sPlus = Math.sqrt(weighted[i].reduce((sum, val, j) => sum + (val - idealBest[j]) ** 2, 0));
        const sMinus = Math.sqrt(weighted[i].reduce((sum, val, j) => sum + (val - idealWorst[j]) ** 2, 0));
        const breakdown: Record<string, CriterionBreakdown> = {};
        criteriaNames.forEach((c, j) => {
            breakdown[c] = { raw: decisionMatrix[i][j], normalized: normMatrix[i][j], weighted: weighted[i][j] };
        });
        return {
            id, name,
            score: applicants.length > 1 ? calculateCC(sPlus, sMinus) : 1,
            evaluation: appWithoutId,
            sPlus, sMinus, breakdown,
        };
    });

    scores.sort((a, b) => b.score - a.score);
    // Standard competition ranking: equal scores share a rank (1, 2, 2, 4).
    scores.forEach((row, i) => {
        row.rank = i > 0 && row.score === scores[i - 1].score ? scores[i - 1].rank : i + 1;
    });
    return scores;
}

function calculateCC(SiPlus: number | null | undefined, SiMinus: number | null | undefined): number {
    if (
        SiPlus == null || SiMinus == null ||         // check null/undefined
        isNaN(SiPlus) || isNaN(SiMinus) ||           // check NaN
        (SiPlus + SiMinus) === 0                     // avoid divide by zero
    ) {
        return 0; // or return null depending on how you want to handle it
    }

    return SiMinus / (SiPlus + SiMinus);
}



export const rankStudent = ( applicants: Applicants[] ): SawScoreType[] => {
    const criteriaWeights: number[] = calculateAHPWeights(pairwiseMatrix);
    console.debug("AHP Criteria Weights:", criteriaWeights);

    const criteriaNames: string[] = ['gwa', 'siblings', 'income', 'involvement'];
    const isBenefit: boolean[] = [true, true, true, true];

    const rankedApplicants: SawScoreType[] = topsis(applicants, criteriaNames, isBenefit, criteriaWeights);
    console.debug("Final Rankings:", rankedApplicants);
    return rankedApplicants;
}
