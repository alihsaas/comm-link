package comm.link;

import org.junit.jupiter.api.Test;

import java.util.concurrent.ThreadLocalRandom;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Performance benchmark comparing sequential and parallel stream processing.
 * 
 * <p>Validates that parallel processing produces identical results to sequential
 * processing for a CPU-bound computation over random sample data.</p>
 */
class CpuBenchmarkTest {
    /**
     * Compares sequential vs parallel computation performance on 2 million samples.
     * 
     * <p>Computes the sum of squared byte values - a simple CPU-bound workload
     * that demonstrates parallel stream efficiency on multi-core systems.</p>
     */
    @Test
    void sequentialVsParallelCpuBenchmark() {
        byte[] samples = new byte[2_000_000];
        ThreadLocalRandom.current().nextBytes(samples);

        long sequentialStart = System.nanoTime();
        long sequential = IntStream.range(0, samples.length)
                .map(i -> samples[i] & 0xFF)
                .map(v -> v * v)
                .asLongStream()
                .sum();
        long sequentialMs = (System.nanoTime() - sequentialStart) / 1_000_000;

        long parallelStart = System.nanoTime();
        long parallel = IntStream.range(0, samples.length)
                .parallel()
                .map(i -> samples[i] & 0xFF)
                .map(v -> v * v)
                .asLongStream()
                .sum();
        long parallelMs = (System.nanoTime() - parallelStart) / 1_000_000;

        System.out.printf("CPU benchmark: sequential=%dms parallel=%dms samples=%d%n",
                sequentialMs, parallelMs, samples.length);
        assertEquals(sequential, parallel);
    }
}