use std::{env, path::PathBuf, process::Command};

fn main() {
    let mut cc = Command::new(env::var_os("CC").unwrap_or_else(|| "cc".into()));
    let object = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("system.o");
    let source = match env::var("CARGO_CFG_TARGET_OS").unwrap().as_str() {
        "macos" => {
            cc.args(["-fobjc-arc", "-mmacosx-version-min=26.0"]);
            for name in ["Foundation", "ImageIO", "CoreImage", "CoreGraphics"] {
                println!("cargo:rustc-link-lib=framework={name}");
            }
            "macos.m"
        }
        "linux" => "linux.c",
        _ => panic!("HEIC requires macOS or Linux"),
    };
    println!("cargo:rerun-if-changed={source}");
    println!("cargo:rerun-if-changed=system.h");
    println!("cargo:rerun-if-env-changed=CC");
    let status = cc
        .args(["-std=c11", "-O2", "-Wall", "-Wextra", "-c", source, "-o"])
        .arg(&object)
        .status()
        .expect("C compiler is required for the system HEIC adapter");
    assert!(status.success(), "Cannot build the system HEIC adapter");
    println!("cargo:rustc-link-arg={}", object.display());
    if source == "linux.c" {
        // After the referring object for --as-needed. Require the system
        // shared library by SONAME; never select a static archive.
        println!("cargo:rustc-link-arg=-l:libheif.so.1");
    }
}
