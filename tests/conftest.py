import pytest

# Import the package from this repository before Home Assistant's test setup
# puts its own (empty) custom_components folder first on the import path.
import custom_components  # noqa: F401


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Let Home Assistant load the integration from custom_components."""
    yield
