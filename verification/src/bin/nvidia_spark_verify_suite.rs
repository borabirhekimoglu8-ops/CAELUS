#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use caelus_verification::nvidia_spark_gates::run_all_nvidia_spark_mandatory_gates;

fn main() {
    match run_all_nvidia_spark_mandatory_gates() {
        Ok(report) => {
            let pretty = serde_json::to_string_pretty(&report).unwrap_or_default();
            println!("{pretty}");
            if !report.overall_passed {
                eprintln!("NVIDIA_SPARK_VERIFICATION_GATES_FAILED");
                std::process::exit(1);
            }
        }
        Err(err) => {
            eprintln!("NVIDIA_SPARK_VERIFICATION_ERROR: {err}");
            std::process::exit(1);
        }
    }
}
