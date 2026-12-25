package com.examguard;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lightweight static heuristic estimator for Time and Space complexity.
 * Results are estimates (not formal proofs) and should be labeled "Estimated" in the UI.
 */
public final class ComplexityEstimator {
    private static final Pattern SORT_CALL = Pattern.compile(
            "\\b(Arrays\\.sort|Collections\\.sort|std::sort|qsort|sorted|sort)\\s*\\(");
    private static final Pattern LOOP_KW = Pattern.compile("^\\s*(for|while)\\b");
    private static final Pattern FUNC_DEF_PY = Pattern.compile("^(\\s*)def\\s+([A-Za-z_][A-Za-z0-9_]*)\\s*\\(");
    private static final Pattern FUNC_DEF_C = Pattern.compile(
            "\\b([A-Za-z_][A-Za-z0-9_]*)\\s*\\([^;{}]*\\)\\s*\\{");
    private static final Pattern DYNAMIC_ALLOC = Pattern.compile(
            "\\b(malloc|calloc|realloc|new\\s+[A-Za-z_][A-Za-z0-9_<>]*\\s*\\[|vector\\s*<|ArrayList|LinkedList|HashMap|HashSet|TreeMap|TreeSet|unordered_map|unordered_set|deque|stack\\s*<|queue\\s*<|priority_queue)");
    private static final Pattern TWO_D_ALLOC = Pattern.compile(
            "(\\[[^\\]]+\\]\\s*\\[[^\\]]+\\]|vector\\s*<\\s*vector\\s*<|new\\s+\\w+\\s*\\[[^\\]]*\\]\\s*\\[)");
    private static final Pattern PY_SPACE = Pattern.compile(
            "(\\[\\s*[^\\]]+\\bfor\\b[^\\]]+\\]|\\bdict\\s*\\(|\\bset\\s*\\(|\\blist\\s*\\(|\\{\\s*[^}]+\\bfor\\b|\\[\\s*[^\\]]*\\]\\s*\\*)");
    private static final Pattern JS_SPACE = Pattern.compile(
            "\\b(new\\s+Array|new\\s+Map|new\\s+Set|\\.map\\s*\\(|\\.filter\\s*\\(|\\.slice\\s*\\()");
    private static final Pattern HALVING = Pattern.compile("(/=\\s*2|>>=\\s*1|//=\\s*2|/\\s*2\\b|>>\\s*1\\b|\\*=\\s*2)");
    private static final Set<String> CONTROL_WORDS = Set.of("if", "else", "for", "while", "switch", "catch", "synchronized", "do");

    public record Estimate(String timeComplexity, String spaceComplexity) {}

    private ComplexityEstimator() {}

    public static Estimate estimate(String language, String sourceCode) {
        if (sourceCode == null || sourceCode.isBlank()) {
            return new Estimate("O(1)", "O(1)");
        }
        String lang = language == null ? "" : language.toUpperCase(Locale.ROOT);
        String clean = stripCommentsAndStrings(sourceCode, "PYTHON".equals(lang));
        int maxLoopDepth = "PYTHON".equals(lang) ? pythonLoopDepth(clean) : braceLoopDepth(clean);
        boolean hasSort = SORT_CALL.matcher(clean).find();
        boolean hasHalving = HALVING.matcher(clean).find();
        RecursionInfo rec = "PYTHON".equals(lang) ? pythonRecursion(clean) : braceRecursion(clean);

        String time = computeTime(maxLoopDepth, hasSort, hasHalving, rec);
        String space = computeSpace(lang, clean, rec.hasRecursion);
        return new Estimate(time, space);
    }

    private static String computeTime(int depth, boolean hasSort, boolean hasHalving, RecursionInfo rec) {
        if (rec.branching >= 2) return "O(2^n)";
        if (depth >= 3) return "O(n^" + depth + ")";
        if (depth == 2) return hasSort ? "O(n^2 log n)" : "O(n^2)";
        if (depth == 1) {
            if (hasSort) return "O(n log n)";
            if (hasHalving && !hasMultipleLinearLoops(depth)) return "O(log n)";
            return "O(n)";
        }
        if (hasSort) return "O(n log n)";
        if (rec.hasRecursion) return hasHalving ? "O(log n)" : "O(n)";
        return "O(1)";
    }

    private static boolean hasMultipleLinearLoops(int depth) {
        return depth != 1;
    }

    private static String computeSpace(String lang, String clean, boolean hasRecursion) {
        if (TWO_D_ALLOC.matcher(clean).find()) return "O(n^2)";
        boolean linearAlloc = DYNAMIC_ALLOC.matcher(clean).find();
        if ("PYTHON".equals(lang) && PY_SPACE.matcher(clean).find()) linearAlloc = true;
        if ("JAVASCRIPT".equals(lang) && JS_SPACE.matcher(clean).find()) linearAlloc = true;
        // C/C++ VLA like "int a[n];" or "char s[N];" (non-numeric size)
        if (("C".equals(lang) || "CPP".equals(lang)) && Pattern.compile("\\[\\s*[A-Za-z_][A-Za-z0-9_]*\\s*\\]").matcher(clean).find()) {
            linearAlloc = true;
        }
        if (linearAlloc || hasRecursion) return "O(n)";
        return "O(1)";
    }

    private static int braceLoopDepth(String code) {
        Deque<Boolean> stack = new ArrayDeque<>();
        int maxDepth = 0;
        boolean pendingLoop = false;
        StringBuilder word = new StringBuilder();

        for (int i = 0; i < code.length(); i++) {
            char c = code.charAt(i);
            if (Character.isLetterOrDigit(c) || c == '_') {
                word.append(c);
                continue;
            }
            if (word.length() > 0) {
                String w = word.toString();
                if (w.equals("for") || w.equals("while") || w.equals("do")) {
                    pendingLoop = true;
                }
                word.setLength(0);
            }
            if (c == '{') {
                stack.push(pendingLoop);
                pendingLoop = false;
                int d = countTrue(stack);
                if (d > maxDepth) maxDepth = d;
            } else if (c == '}') {
                if (!stack.isEmpty()) stack.pop();
            } else if (c == ';') {
                // Single-statement loop without braces counts as depth+1 transiently
                if (pendingLoop) {
                    int d = countTrue(stack) + 1;
                    if (d > maxDepth) maxDepth = d;
                    pendingLoop = false;
                }
            }
        }
        return maxDepth;
    }

    private static int pythonLoopDepth(String code) {
        Deque<int[]> stack = new ArrayDeque<>(); // [indent, isLoop (1/0)]
        int maxDepth = 0;
        for (String line : code.split("\n")) {
            if (line.isBlank()) continue;
            int indent = leadingSpaces(line);
            while (!stack.isEmpty() && indent <= stack.peek()[0]) {
                stack.pop();
            }
            if (LOOP_KW.matcher(line).find()) {
                stack.push(new int[]{indent, 1});
                int d = 0;
                for (int[] e : stack) d += e[1];
                if (d > maxDepth) maxDepth = d;
            }
        }
        return maxDepth;
    }

    private record RecursionInfo(boolean hasRecursion, int branching) {}

    private static RecursionInfo pythonRecursion(String code) {
        String[] lines = code.split("\n");
        String currentFn = null;
        int fnIndent = -1;
        int maxBranch = 0;
        boolean found = false;
        int callsInFn = 0;

        for (String line : lines) {
            if (line.isBlank()) continue;
            int indent = leadingSpaces(line);
            Matcher m = FUNC_DEF_PY.matcher(line);
            if (m.find()) {
                if (callsInFn > 0) {
                    found = true;
                    maxBranch = Math.max(maxBranch, callsInFn >= 2 ? 2 : 1);
                }
                fnIndent = indent;
                currentFn = m.group(2);
                callsInFn = 0;
                continue;
            }
            if (currentFn != null && indent <= fnIndent) {
                if (callsInFn > 0) {
                    found = true;
                    maxBranch = Math.max(maxBranch, callsInFn >= 2 ? 2 : 1);
                }
                currentFn = null;
                callsInFn = 0;
            } else if (currentFn != null) {
                Matcher cm = Pattern.compile("\\b" + Pattern.quote(currentFn) + "\\s*\\(").matcher(line);
                while (cm.find()) callsInFn++;
            }
        }
        if (callsInFn > 0) {
            found = true;
            maxBranch = Math.max(maxBranch, callsInFn >= 2 ? 2 : 1);
        }
        return new RecursionInfo(found, maxBranch);
    }

    private static RecursionInfo braceRecursion(String code) {
        Matcher m = FUNC_DEF_C.matcher(code);
        boolean found = false;
        int maxBranch = 0;
        while (m.find()) {
            String name = m.group(1);
            if (CONTROL_WORDS.contains(name) || name.equals("main")) continue;
            int start = m.end() - 1;
            int depth = 0, end = start;
            for (int i = start; i < code.length(); i++) {
                if (code.charAt(i) == '{') depth++;
                else if (code.charAt(i) == '}') {
                    depth--;
                    if (depth == 0) { end = i; break; }
                }
            }
            if (end > start) {
                String body = code.substring(start + 1, end);
                Matcher cm = Pattern.compile("\\b" + Pattern.quote(name) + "\\s*\\(").matcher(body);
                int calls = 0;
                while (cm.find()) calls++;
                if (calls > 0) {
                    found = true;
                    maxBranch = Math.max(maxBranch, calls >= 2 ? 2 : 1);
                }
            }
        }
        return new RecursionInfo(found, maxBranch);
    }

    private static int countTrue(Deque<Boolean> stack) {
        int c = 0;
        for (Boolean b : stack) if (Boolean.TRUE.equals(b)) c++;
        return c;
    }

    private static int leadingSpaces(String s) {
        int i = 0;
        while (i < s.length() && (s.charAt(i) == ' ' || s.charAt(i) == '\t')) i++;
        return i;
    }

    private static String stripCommentsAndStrings(String src, boolean isPython) {
        StringBuilder out = new StringBuilder(src.length());
        int n = src.length();
        for (int i = 0; i < n; i++) {
            char c = src.charAt(i);
            if (isPython && c == '#') {
                while (i < n && src.charAt(i) != '\n') i++;
                out.append('\n');
            } else if (!isPython && c == '/' && i + 1 < n && src.charAt(i + 1) == '/') {
                while (i < n && src.charAt(i) != '\n') i++;
                out.append('\n');
            } else if (!isPython && c == '/' && i + 1 < n && src.charAt(i + 1) == '*') {
                i += 2;
                while (i + 1 < n && !(src.charAt(i) == '*' && src.charAt(i + 1) == '/')) i++;
                i++;
            } else if (c == '"' || c == '\'') {
                char q = c;
                i++;
                while (i < n && src.charAt(i) != q) {
                    if (src.charAt(i) == '\\' && i + 1 < n) i++;
                    i++;
                }
                out.append(" ");
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }
}
