from pathlib import Path
from types import SimpleNamespace
import pytest
import torch
from studio.backend.executor import executor
from studio.backend.schemas.graph import GraphJson


def test_cuda_selection_command(monkeypatch, naml_graph):
    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 3)
    monkeypatch.setattr(torch.cuda, "mem_get_info", lambda index: [(100, 1000), (800, 1000), (300, 1000)][index])
    graph = GraphJson.model_validate(naml_graph)
    config = SimpleNamespace(data_config="config/data/mind.yaml", generated_file="model.yaml",
                             embed_config="config/embed/null.yaml", exp_config="exp.yaml")
    for device, index, expected in [("cpu", None, "-1"), ("auto", None, "1"),
                                     ("cuda", None, "1"), ("cuda", 0, "0"), ("cuda", 2, "2")]:
        graph.train.device, graph.train.cuda_index = device, index
        command = executor._build_command(graph, config, script=Path("trainer.py"))
        assert command[command.index("--cuda") + 1] == expected
    monkeypatch.setattr(torch.cuda, "is_available", lambda: False)
    graph.train.device = "auto"
    command = executor._build_command(graph, config, script=Path("trainer.py"))
    assert command[command.index("--cuda") + 1] == "-1"
    with pytest.raises(ValueError, match="unavailable"):
        executor._automatic_cuda_index()


def test_environment_lists_gpu_names(monkeypatch):
    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 2)
    monkeypatch.setattr(torch.cuda, "get_device_name", lambda index: f"Test GPU {index}")
    report = executor.environment_report()
    assert report["cuda_devices"] == [{"index": 0, "name": "Test GPU 0"}, {"index": 1, "name": "Test GPU 1"}]


@pytest.mark.parametrize("free_memory,expected", [([100, 900, 300], 1), ([900, 100, 300], 0), ([100, 300, 900], 2), ([900, 900, 100], 0)])
def test_auto_device_uses_most_free_visible_memory(monkeypatch, free_memory, expected):
    from studio.backend.executor.device import auto_device_index
    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: len(free_memory))
    monkeypatch.setattr(torch.cuda, "mem_get_info", lambda index: (free_memory[index], 1000))
    assert auto_device_index() == expected


def test_auto_device_handles_no_visible_gpus_and_memory_query_failure(monkeypatch):
    from studio.backend.executor.device import auto_device_index
    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 0)
    assert auto_device_index() == -1
    monkeypatch.setattr(torch.cuda, "device_count", lambda: 3)
    def memory(index):
        if index == 0:
            raise RuntimeError("Cannot query GPU")
        return (index * 100, 1000)
    monkeypatch.setattr(torch.cuda, "mem_get_info", memory)
    assert auto_device_index() == 2
