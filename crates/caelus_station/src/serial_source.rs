//! USB / RS-232 serial NMEA 0183 receiver discovery and input for `caelus_station`.
//!
//! Disabled on Android (`cfg(target_os = "android")`), where only local UDP reception is supported.

use crate::StationError;
use serde::{Deserialize, Serialize};
use std::io::{self, Read};

pub const DEFAULT_SERIAL_BAUD: u32 = 38_400;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SerialPortDescriptor {
    pub port_name: String,
    pub transport: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usb_vid: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usb_pid: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manufacturer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub product: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serial_number: Option<String>,
}

/// Lists available serial ports for standalone USB AIS receivers.
/// On Android, returns an empty list because USB serial receivers are out of scope.
pub fn list_serial_ports() -> Result<Vec<SerialPortDescriptor>, StationError> {
    #[cfg(not(target_os = "android"))]
    {
        let ports = serialport::available_ports().map_err(map_serialport_error)?;
        let mut out: Vec<SerialPortDescriptor> = ports
            .into_iter()
            .map(|p| match p.port_type {
                serialport::SerialPortType::UsbPort(u) => SerialPortDescriptor {
                    port_name: p.port_name,
                    transport: "usb".to_string(),
                    usb_vid: Some(u.vid),
                    usb_pid: Some(u.pid),
                    manufacturer: u.manufacturer,
                    product: u.product,
                    serial_number: u.serial_number,
                },
                serialport::SerialPortType::PciPort => SerialPortDescriptor {
                    port_name: p.port_name,
                    transport: "pci".to_string(),
                    usb_vid: None,
                    usb_pid: None,
                    manufacturer: None,
                    product: None,
                    serial_number: None,
                },
                serialport::SerialPortType::BluetoothPort => SerialPortDescriptor {
                    port_name: p.port_name,
                    transport: "bluetooth".to_string(),
                    usb_vid: None,
                    usb_pid: None,
                    manufacturer: None,
                    product: None,
                    serial_number: None,
                },
                serialport::SerialPortType::Unknown => SerialPortDescriptor {
                    port_name: p.port_name,
                    transport: "unknown".to_string(),
                    usb_vid: None,
                    usb_pid: None,
                    manufacturer: None,
                    product: None,
                    serial_number: None,
                },
            })
            .collect();
        out.sort_by(|a, b| a.port_name.cmp(&b.port_name));
        Ok(out)
    }
    #[cfg(target_os = "android")]
    {
        Ok(Vec::new())
    }
}

/// Abstraction over opening a serial port so unit tests can inject busy or unplugged USB receivers.
pub trait SerialOpener: Send + Sync {
    fn open(&self, port_name: &str, baud_rate: u32) -> Result<Box<dyn Read + Send>, StationError>;
}

#[derive(Debug, Default, Clone, Copy)]
pub struct DefaultSerialOpener;

impl SerialOpener for DefaultSerialOpener {
    fn open(&self, port_name: &str, baud_rate: u32) -> Result<Box<dyn Read + Send>, StationError> {
        let trimmed = port_name.trim();
        if trimmed.is_empty() {
            return Err(StationError::InvalidArg(
                "Serial port name must not be empty".to_string(),
            ));
        }
        if baud_rate == 0 {
            return Err(StationError::InvalidArg(
                "Serial baud rate must be > 0".to_string(),
            ));
        }
        #[cfg(not(target_os = "android"))]
        {
            let port = serialport::new(trimmed, baud_rate)
                .timeout(std::time::Duration::from_millis(250))
                .open()
                .map_err(|e| map_serialport_error_for_port(trimmed, e))?;
            Ok(port)
        }
        #[cfg(target_os = "android")]
        {
            Err(StationError::UnsupportedSource(
                "USB serial AIS receivers are not supported on Android; use UDP instead."
                    .to_string(),
            ))
        }
    }
}

/// Classifies an `io::Error` encountered while reading an open serial port.
pub fn classify_serial_io_error(err: &io::Error, port_name: &str) -> StationError {
    if is_port_in_use_io_error(err) {
        return StationError::PortInUse(format!("Serial port {port_name} is in use: {err}"));
    }
    if is_disconnect_io_error(err) {
        return StationError::SerialDisconnected(format!(
            "USB serial receiver on {port_name} disconnected: {err}"
        ));
    }
    StationError::Io(io::Error::new(
        err.kind(),
        format!("Serial read error on {port_name}: {err}"),
    ))
}

pub(crate) fn is_port_in_use_io_error(err: &io::Error) -> bool {
    matches!(
        err.kind(),
        io::ErrorKind::PermissionDenied | io::ErrorKind::AddrInUse
    ) || matches!(err.raw_os_error(), Some(5 | 32))
}

pub(crate) fn is_disconnect_io_error(err: &io::Error) -> bool {
    matches!(
        err.kind(),
        io::ErrorKind::NotFound
            | io::ErrorKind::BrokenPipe
            | io::ErrorKind::NotConnected
            | io::ErrorKind::ConnectionReset
            | io::ErrorKind::UnexpectedEof
    ) || matches!(err.raw_os_error(), Some(2 | 22 | 31 | 1167))
}

#[cfg(not(target_os = "android"))]
fn map_serialport_error(err: serialport::Error) -> StationError {
    match err.kind {
        serialport::ErrorKind::NoDevice => StationError::SerialDisconnected(err.description),
        serialport::ErrorKind::InvalidInput => StationError::InvalidArg(err.description),
        serialport::ErrorKind::Io(io::ErrorKind::PermissionDenied) => {
            StationError::PortInUse(err.description)
        }
        serialport::ErrorKind::Io(
            io::ErrorKind::NotFound | io::ErrorKind::BrokenPipe | io::ErrorKind::NotConnected,
        ) => StationError::SerialDisconnected(err.description),
        serialport::ErrorKind::Io(k) => StationError::Io(io::Error::new(k, err.description)),
        serialport::ErrorKind::Unknown => StationError::Io(io::Error::other(err.description)),
    }
}

#[cfg(not(target_os = "android"))]
fn map_serialport_error_for_port(port_name: &str, err: serialport::Error) -> StationError {
    let msg = format!("{port_name}: {}", err.description);
    match err.kind {
        serialport::ErrorKind::NoDevice => StationError::SerialDisconnected(msg),
        serialport::ErrorKind::InvalidInput => StationError::InvalidArg(msg),
        serialport::ErrorKind::Io(io::ErrorKind::PermissionDenied) => StationError::PortInUse(msg),
        serialport::ErrorKind::Io(
            io::ErrorKind::NotFound | io::ErrorKind::BrokenPipe | io::ErrorKind::NotConnected,
        ) => StationError::SerialDisconnected(msg),
        serialport::ErrorKind::Io(k) => StationError::Io(io::Error::new(k, msg)),
        serialport::ErrorKind::Unknown => {
            let lower = err.description.to_ascii_lowercase();
            if lower.contains("access is denied")
                || lower.contains("permission denied")
                || lower.contains("busy")
            {
                StationError::PortInUse(msg)
            } else {
                StationError::Io(io::Error::other(msg))
            }
        }
    }
}
