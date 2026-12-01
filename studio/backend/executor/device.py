"""Select a visible training device on the machine running the task."""
from __future__ import annotations


def automatic_cuda_index() -> int:
    import torch

    if not torch.cuda.is_available() or torch.cuda.device_count() == 0:
        raise ValueError("CUDA is unavailable.")
    available = []
    for index in range(torch.cuda.device_count()):
        try:
            free, _ = torch.cuda.mem_get_info(index)
            available.append((free, -index))
        except Exception:
            continue
    return -max(available)[1] if available else 0


def auto_device_index() -> int:
    """Use the GPU with the most free memory, or CPU when CUDA is unavailable."""
    try:
        return automatic_cuda_index()
    except Exception:
        return -1
