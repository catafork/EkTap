package np.ektap.conductor.ui

import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.viewmodel.CreationExtras
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import np.ektap.conductor.EkTapApp
import np.ektap.conductor.ui.earnings.EarningsViewModel
import np.ektap.conductor.ui.login.LoginViewModel
import np.ektap.conductor.ui.trip.TripViewModel

/** Manual ViewModel factory: no DI framework. */
object AppViewModels {
    private fun CreationExtras.repository() = (this[APPLICATION_KEY] as EkTapApp).container.repository

    val Factory = viewModelFactory {
        initializer { LoginViewModel(repository()) }
        initializer { TripViewModel(repository()) }
        initializer { EarningsViewModel(repository()) }
    }
}
